// Backend: Express REST API (Sequelize + SQLite) and static server for the frontend.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const express = require("express");
const multer = require("multer");
const { Op, ValidationError } = require("sequelize");
const { sequelize, Task, Attachment } = require("./models");

const app = express();
const PORT = process.env.PORT || 3000;
const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(__dirname, "uploads");
const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB
const MAX_FILES = 5;

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

// ---------- File uploads ----------
const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    // Random stored name so user-supplied filenames never touch the filesystem.
    filename: (req, file, cb) => cb(null, crypto.randomUUID() + path.extname(file.originalname).slice(0, 20)),
  }),
  limits: { fileSize: MAX_FILE_SIZE, files: MAX_FILES },
});

// Multer decodes filenames as latin1; convert back to UTF-8.
const fixName = name => Buffer.from(name, "latin1").toString("utf8");

function removeFiles(storedNames) {
  for (const name of storedNames) {
    fs.rm(path.join(UPLOAD_DIR, name), { force: true }, () => {});
  }
}

async function saveAttachments(taskId, files = [], transaction) {
  return Promise.all(files.map(f => Attachment.create({
    taskId,
    originalName: fixName(f.originalname),
    storedName: f.filename,
    mimeType: f.mimetype,
    size: f.size,
  }, { transaction })));
}

// If a request fails after files were saved to disk, clean them up.
function cleanupOnError(handler) {
  return async (req, res, next) => {
    try {
      await handler(req, res, next);
    } catch (err) {
      removeFiles((req.files || []).map(f => f.filename));
      next(err);
    }
  };
}

// ---------- Helpers ----------
const withAttachments = { include: [{ model: Attachment, as: "attachments" }] };

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

function parseId(value) {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw httpError(400, "Invalid id");
  return id;
}

async function findTask(id) {
  const task = await Task.findByPk(parseId(id), withAttachments);
  if (!task) throw httpError(404, "Task not found");
  return task;
}

// Build a Task field object from a request body, only including fields that were sent.
function taskFields(body = {}) {
  const fields = {};
  if (body.title !== undefined) fields.title = String(body.title).trim();
  if (body.description !== undefined) fields.description = String(body.description).trim();
  if (body.deadline !== undefined) {
    if (body.deadline === null || body.deadline === "") {
      fields.deadline = null;
    } else {
      const d = new Date(body.deadline);
      if (Number.isNaN(d.getTime())) throw httpError(400, "Deadline must be a valid date");
      fields.deadline = d;
    }
  }
  if (body.done !== undefined) {
    if (typeof body.done === "boolean") fields.done = body.done;
    else if (body.done === "true" || body.done === "false") fields.done = body.done === "true";
    else throw httpError(400, "done must be a boolean");
  }
  return fields;
}

app.use((req, res, next) => { res.set("X-Content-Type-Options", "nosniff"); next(); });
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

// ---------- Task routes ----------

// GET /api/tasks?status=all|active|completed|overdue
app.get("/api/tasks", async (req, res) => {
  const where = {};
  const status = req.query.status || "all";
  if (status === "active") where.done = false;
  else if (status === "completed") where.done = true;
  else if (status === "overdue") Object.assign(where, { done: false, deadline: { [Op.lt]: new Date() } });
  else if (status !== "all") throw httpError(400, "status must be all, active, completed or overdue");

  const tasks = await Task.findAll({
    where,
    ...withAttachments,
    // Unfinished first, then soonest deadline (tasks with no deadline last), then newest.
    order: [
      ["done", "ASC"],
      [sequelize.literal("deadline IS NULL"), "ASC"],
      ["deadline", "ASC"],
      ["createdAt", "DESC"],
    ],
  });
  res.json(tasks);
});

// GET /api/tasks/:id
app.get("/api/tasks/:id", async (req, res) => {
  res.json(await findTask(req.params.id));
});

// POST /api/tasks — multipart/form-data or JSON: title, description?, deadline?, attachments[]?
app.post("/api/tasks", upload.array("attachments", MAX_FILES), cleanupOnError(async (req, res) => {
  if (!req.body || req.body.title === undefined) throw httpError(400, "Title is required");
  const task = await sequelize.transaction(async transaction => {
    const t = await Task.create(taskFields(req.body), { transaction });
    await saveAttachments(t.id, req.files, transaction);
    return t;
  });
  res.status(201).json(await findTask(task.id));
}));

// PATCH /api/tasks/:id — JSON: any of title, description, deadline, done
app.patch("/api/tasks/:id", async (req, res) => {
  const task = await findTask(req.params.id);
  await task.update(taskFields(req.body));
  res.json(await findTask(task.id));
});

// DELETE /api/tasks/:id — deletes the task and its attachment files
app.delete("/api/tasks/:id", async (req, res) => {
  const task = await findTask(req.params.id);
  const files = task.attachments.map(a => a.storedName);
  await sequelize.transaction(async transaction => {
    await Attachment.destroy({ where: { taskId: task.id }, transaction });
    await task.destroy({ transaction });
  });
  removeFiles(files);
  res.status(204).end();
});

// DELETE /api/tasks?completed=true — clear all completed tasks
app.delete("/api/tasks", async (req, res) => {
  if (req.query.completed !== "true") throw httpError(400, "Use ?completed=true to clear completed tasks");
  const tasks = await Task.findAll({ where: { done: true }, ...withAttachments });
  const ids = tasks.map(t => t.id);
  const files = tasks.flatMap(t => t.attachments.map(a => a.storedName));
  await sequelize.transaction(async transaction => {
    await Attachment.destroy({ where: { taskId: ids }, transaction });
    await Task.destroy({ where: { id: ids }, transaction });
  });
  removeFiles(files);
  res.json({ deleted: ids.length });
});

// ---------- Attachment routes ----------

// POST /api/tasks/:id/attachments — add files to an existing task
app.post("/api/tasks/:id/attachments", upload.array("attachments", MAX_FILES), cleanupOnError(async (req, res) => {
  const task = await findTask(req.params.id);
  if (!req.files || req.files.length === 0) throw httpError(400, "No files uploaded");
  if (task.attachments.length + req.files.length > 20) throw httpError(400, "A task can have at most 20 attachments");
  await saveAttachments(task.id, req.files);
  res.status(201).json(await findTask(task.id));
}));

// GET /api/attachments/:id — download a file (always as a download, never rendered inline)
app.get("/api/attachments/:id", async (req, res) => {
  const att = await Attachment.findByPk(parseId(req.params.id));
  if (!att) throw httpError(404, "Attachment not found");
  res.download(path.join(UPLOAD_DIR, att.storedName), att.originalName);
});

// DELETE /api/attachments/:id
app.delete("/api/attachments/:id", async (req, res) => {
  const att = await Attachment.findByPk(parseId(req.params.id));
  if (!att) throw httpError(404, "Attachment not found");
  await att.destroy();
  removeFiles([att.storedName]);
  res.status(204).end();
});

// ---------- Errors ----------
app.use("/api", (req, res) => res.status(404).json({ error: "Not found" }));

app.use((err, req, res, next) => {
  if (err instanceof ValidationError) {
    return res.status(400).json({ error: err.errors.map(e => e.message).join(", ") });
  }
  if (err instanceof multer.MulterError) {
    const messages = {
      LIMIT_FILE_SIZE: `Each file must be at most ${MAX_FILE_SIZE / 1024 / 1024} MB`,
      LIMIT_FILE_COUNT: `You can upload at most ${MAX_FILES} files at a time`,
    };
    return res.status(400).json({ error: messages[err.code] || err.message });
  }
  if (!err.status || err.status >= 500) console.error(err);
  res.status(err.status || 500).json({ error: err.status ? err.message : "Internal server error" });
});

// ---------- Start ----------
sequelize.sync().then(() => {
  app.listen(PORT, () => console.log(`To-Do app running at http://localhost:${PORT}`));
});
