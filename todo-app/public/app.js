// Frontend: talks to the backend REST API at /api/tasks.
const $ = sel => document.querySelector(sel);
const form = $("#task-form");
const list = $("#task-list");
const emptyMsg = $("#empty");
const errorEl = $("#error");
const countEl = $("#count");
const clearBtn = $("#clear-completed");
const filterButtons = document.querySelectorAll(".filters button");
const taskTemplate = $("#task-template");
const editTemplate = $("#edit-template");

let tasks = [];
let filter = "all";
let editingId = null;

// ---------- API ----------
async function api(path, { method = "GET", json, formData } = {}) {
  const options = { method };
  if (json !== undefined) {
    options.headers = { "Content-Type": "application/json" };
    options.body = JSON.stringify(json);
  } else if (formData) {
    options.body = formData; // browser sets the multipart Content-Type
  }
  const res = await fetch(path, options);
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return res.status === 204 ? null : res.json();
}

function showError(err) {
  errorEl.textContent = err ? `⚠️ ${err.message}` : "";
  errorEl.hidden = !err;
}

// Run an API action, show any error, then re-render.
async function run(action) {
  try {
    await action();
    showError(null);
  } catch (err) {
    showError(err);
  }
  render();
}

const replaceTask = updated => { tasks = tasks.map(t => (t.id === updated.id ? updated : t)); };

const loadTasks = () => run(async () => { tasks = await api("/api/tasks"); });

const updateTask = (id, changes) => run(async () => {
  replaceTask(await api(`/api/tasks/${id}`, { method: "PATCH", json: changes }));
});

const deleteTask = id => run(async () => {
  await api(`/api/tasks/${id}`, { method: "DELETE" });
  tasks = tasks.filter(t => t.id !== id);
});

const attachFiles = (id, files) => run(async () => {
  const fd = new FormData();
  for (const f of files) fd.append("attachments", f);
  replaceTask(await api(`/api/tasks/${id}/attachments`, { method: "POST", formData: fd }));
});

const deleteAttachment = (taskId, attId) => run(async () => {
  await api(`/api/attachments/${attId}`, { method: "DELETE" });
  const task = tasks.find(t => t.id === taskId);
  task.attachments = task.attachments.filter(a => a.id !== attId);
});

const clearCompleted = () => run(async () => {
  await api("/api/tasks?completed=true", { method: "DELETE" });
  tasks = tasks.filter(t => !t.done);
});

// ---------- Helpers ----------
const isOverdue = t => !t.done && t.deadline && new Date(t.deadline) < new Date();

// ISO string -> value for <input type="datetime-local"> (in local time)
function toLocalInput(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// datetime-local value -> ISO string (or null when empty)
const fromLocalInput = value => (value ? new Date(value).toISOString() : null);

function formatDeadline(iso) {
  const d = new Date(iso);
  const text = d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  const hoursLeft = (d - new Date()) / 36e5;
  if (hoursLeft < 0) return { text: `⏰ Overdue · ${text}`, cls: "overdue" };
  if (hoursLeft < 24) return { text: `⏳ Due soon · ${text}`, cls: "soon" };
  return { text: `📅 ${text}`, cls: "" };
}

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

// ---------- Rendering ----------
function renderTask(task) {
  const li = taskTemplate.content.firstElementChild.cloneNode(true);
  li.classList.toggle("done", task.done);

  if (editingId === task.id) {
    renderEditForm(li, task);
    return li;
  }

  const toggle = li.querySelector(".toggle");
  toggle.checked = task.done;
  toggle.addEventListener("change", () => updateTask(task.id, { done: toggle.checked }));

  // textContent everywhere: user input is never interpreted as HTML.
  li.querySelector(".title").textContent = task.title;
  li.querySelector(".description").textContent = task.description;

  const deadlineEl = li.querySelector(".deadline");
  if (task.deadline) {
    const { text, cls } = formatDeadline(task.deadline);
    deadlineEl.textContent = task.done ? `📅 ${new Date(task.deadline).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}` : text;
    if (cls && !task.done) deadlineEl.classList.add(cls);
  }

  const attList = li.querySelector(".attachments");
  for (const att of task.attachments || []) {
    const item = document.createElement("li");
    const link = document.createElement("a");
    link.href = `/api/attachments/${att.id}`;
    link.textContent = `📄 ${att.originalName}`;
    link.title = att.originalName;
    const size = document.createElement("span");
    size.className = "size";
    size.textContent = ` (${formatSize(att.size)})`;
    const remove = document.createElement("button");
    remove.textContent = "✕";
    remove.setAttribute("aria-label", `Remove ${att.originalName}`);
    remove.addEventListener("click", () => {
      if (confirm(`Remove attachment "${att.originalName}"?`)) deleteAttachment(task.id, att.id);
    });
    item.append(link, size, remove);
    attList.appendChild(item);
  }

  const attachInput = li.querySelector(".attach-input");
  attachInput.addEventListener("change", () => {
    if (attachInput.files.length) attachFiles(task.id, attachInput.files);
  });

  li.querySelector(".edit").addEventListener("click", () => { editingId = task.id; render(); });
  li.querySelector(".delete").addEventListener("click", () => {
    if (confirm(`Delete task "${task.title}"?`)) deleteTask(task.id);
  });

  return li;
}

function renderEditForm(li, task) {
  const editForm = editTemplate.content.firstElementChild.cloneNode(true);
  editForm.elements.title.value = task.title;
  editForm.elements.description.value = task.description;
  editForm.elements.deadline.value = toLocalInput(task.deadline);

  editForm.querySelector(".cancel").addEventListener("click", () => { editingId = null; render(); });
  editForm.addEventListener("submit", e => {
    e.preventDefault();
    editingId = null;
    updateTask(task.id, {
      title: editForm.elements.title.value,
      description: editForm.elements.description.value,
      deadline: fromLocalInput(editForm.elements.deadline.value),
    });
  });

  li.replaceChildren(editForm);
  setTimeout(() => editForm.elements.title.focus());
}

function render() {
  const visible = tasks.filter(t =>
    filter === "active" ? !t.done
      : filter === "completed" ? t.done
      : filter === "overdue" ? isOverdue(t)
      : true
  );

  list.replaceChildren(...visible.map(renderTask));

  const messages = {
    all: "No tasks yet — add one above! 🎉",
    active: "Nothing left to do. Nice work! ✅",
    overdue: "Nothing overdue. 👍",
    completed: "No completed tasks yet.",
  };
  emptyMsg.hidden = visible.length > 0;
  emptyMsg.textContent = messages[filter];

  const remaining = tasks.filter(t => !t.done).length;
  const overdue = tasks.filter(isOverdue).length;
  countEl.textContent = `${remaining} task${remaining === 1 ? "" : "s"} left` + (overdue ? ` · ${overdue} overdue` : "");
  clearBtn.hidden = !tasks.some(t => t.done);
}

// ---------- Events ----------
form.addEventListener("submit", async e => {
  e.preventDefault();
  const fd = new FormData(form);
  fd.set("title", fd.get("title").trim());
  if (!fd.get("title")) return;
  // Convert local datetime to ISO so the server stores the right moment.
  const deadline = fd.get("deadline");
  if (deadline) fd.set("deadline", fromLocalInput(deadline));
  else fd.delete("deadline");
  // Drop the empty file entry browsers send when no file is chosen.
  if (!form.elements.attachments.files.length) fd.delete("attachments");

  const submit = form.querySelector("button[type=submit]");
  submit.disabled = true;
  await run(async () => {
    tasks = [...tasks, await api("/api/tasks", { method: "POST", formData: fd })];
    form.reset();
    form.elements.title.focus();
  });
  submit.disabled = false;
  loadTasks(); // re-fetch so the list uses the server's sort order
});

filterButtons.forEach(btn => {
  btn.addEventListener("click", () => {
    filter = btn.dataset.filter;
    filterButtons.forEach(b => b.classList.toggle("active", b === btn));
    render();
  });
});

clearBtn.addEventListener("click", () => {
  if (confirm("Delete all completed tasks?")) clearCompleted();
});

loadTasks();
// Refresh deadline badges (overdue / due soon) every minute.
setInterval(() => { if (editingId === null) render(); }, 60_000);
