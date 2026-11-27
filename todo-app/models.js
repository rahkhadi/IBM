// Database layer: Sequelize ORM with SQLite.
// The database file (database.sqlite) is created automatically on first run.
const path = require("path");
const { Sequelize, DataTypes } = require("sequelize");

const sequelize = new Sequelize({
  dialect: "sqlite",
  storage: process.env.DB_PATH || path.join(__dirname, "database.sqlite"),
  logging: false,
});

// A task the user needs to do.
const Task = sequelize.define("Task", {
  title: {
    type: DataTypes.STRING(200),
    allowNull: false,
    validate: { notEmpty: { msg: "Title is required" }, len: { args: [0, 200], msg: "Title must be at most 200 characters" } },
  },
  description: {
    type: DataTypes.TEXT,
    allowNull: false,
    defaultValue: "",
    validate: { len: { args: [0, 5000], msg: "Description must be at most 5000 characters" } },
  },
  deadline: {
    type: DataTypes.DATE,
    allowNull: true,
    validate: { isDate: { msg: "Deadline must be a valid date" } },
  },
  done: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false,
  },
});

// A file attached to a task. The file itself lives in /uploads; this row stores its metadata.
const Attachment = sequelize.define("Attachment", {
  originalName: { type: DataTypes.STRING, allowNull: false },
  storedName: { type: DataTypes.STRING, allowNull: false, unique: true },
  mimeType: { type: DataTypes.STRING, allowNull: false },
  size: { type: DataTypes.INTEGER, allowNull: false },
});

Task.hasMany(Attachment, { as: "attachments", foreignKey: { name: "taskId", allowNull: false }, onDelete: "CASCADE" });
Attachment.belongsTo(Task, { foreignKey: "taskId" });

module.exports = { sequelize, Task, Attachment };
