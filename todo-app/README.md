# To-Do App (full stack)

| Layer     | Tech                                   | File(s)                         |
|-----------|----------------------------------------|---------------------------------|
| Frontend  | HTML, CSS, vanilla JavaScript          | `public/`                       |
| Backend   | Node.js + Express 5, Multer (uploads)  | `server.js`                     |
| Database  | SQLite via **Sequelize** ORM           | `models.js` → `database.sqlite` |

## Features
- Create tasks with a **title**, **description**, **deadline** and **file attachments**
- Edit, complete and delete tasks; add or remove attachments later
- Filters: All / Active / Overdue / Completed; "Clear completed"
- Deadline badges: overdue (red), due within 24h (amber)
- Data persists in a SQLite database; uploaded files are stored in `uploads/`

## Run
```bash
npm install
npm start          # or: npm run dev  (auto-restart on changes)
```
Open http://localhost:3000

## Database models
- **Task**: `id, title, description, deadline, done, createdAt, updatedAt`
- **Attachment**: `id, taskId → Task, originalName, storedName, mimeType, size`
  (Task hasMany Attachment)

Tables are created automatically on startup with `sequelize.sync()`.

## REST API
| Method | Endpoint                         | Description |
|--------|----------------------------------|-------------|
| GET    | `/api/tasks?status=all\|active\|completed\|overdue` | List tasks (with attachments) |
| GET    | `/api/tasks/:id`                 | Get one task |
| POST   | `/api/tasks`                     | Create task (multipart: `title`, `description`, `deadline`, `attachments[]`, or JSON) |
| PATCH  | `/api/tasks/:id`                 | Update any of `title`, `description`, `deadline`, `done` (JSON) |
| DELETE | `/api/tasks/:id`                 | Delete task and its files |
| DELETE | `/api/tasks?completed=true`      | Delete all completed tasks |
| POST   | `/api/tasks/:id/attachments`     | Upload more files to a task |
| GET    | `/api/attachments/:id`           | Download a file |
| DELETE | `/api/attachments/:id`           | Remove a file |

Limits: 10 MB per file, 5 files per upload, 20 files per task.

## Config (env vars)
`PORT` (default 3000), `DB_PATH` (default `./database.sqlite`), `UPLOAD_DIR` (default `./uploads`)
