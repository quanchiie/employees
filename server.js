const express = require('express');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const app = express();
const PORT = 3000;

// ---------- База данных ----------
const db = new DatabaseSync('employees.db');

db.exec(`
  CREATE TABLE IF NOT EXISTS departments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT UNIQUE NOT NULL
  );
  CREATE TABLE IF NOT EXISTS positions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT UNIQUE NOT NULL
  );
  CREATE TABLE IF NOT EXISTS employees (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    fio TEXT NOT NULL,
    birth_date TEXT NOT NULL,
    passport TEXT NOT NULL,
    contact TEXT NOT NULL,
    address TEXT NOT NULL,
    department_id INTEGER NOT NULL REFERENCES departments(id),
    position_id INTEGER NOT NULL REFERENCES positions(id),
    salary REAL NOT NULL,
    hire_date TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    fired_at TEXT
  );
`);

// Начальное наполнение справочников
const depCount = db.prepare('SELECT COUNT(*) AS c FROM departments').get().c;
if (depCount === 0) {
  const insDep = db.prepare('INSERT INTO departments (name) VALUES (?)');
  ['Бухгалтерия', 'ИТ-отдел', 'Продажи', 'HR', 'Логистика'].forEach(n => insDep.run(n));
  const insPos = db.prepare('INSERT INTO positions (name) VALUES (?)');
  ['Менеджер', 'Бухгалтер', 'Разработчик', 'Аналитик', 'Кладовщик', 'Директор'].forEach(n => insPos.run(n));
}

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ---------- Валидация ----------
const RE_PASSPORT = /^\d{4} \d{6}$/;                 // 0000 000000
const RE_PHONE = /^\+7 \(\d{3}\) \d{3}-\d{2}-\d{2}$/; // +7 (000) 000-00-00
const RE_DATE = /^\d{4}-\d{2}-\d{2}$/;

function validate(body) {
  const errors = [];
  if (!body.fio || !body.fio.trim()) errors.push('Укажите ФИО');
  if (!RE_DATE.test(body.birth_date || '')) errors.push('Дата рождения: формат ГГГГ-ММ-ДД');
  if (!RE_PASSPORT.test(body.passport || '')) errors.push('Паспорт: формат 0000 000000');
  if (!RE_PHONE.test(body.contact || '')) errors.push('Телефон: формат +7 (000) 000-00-00');
  if (!body.address || !body.address.trim()) errors.push('Укажите адрес');
  if (!body.salary || isNaN(Number(body.salary)) || Number(body.salary) <= 0) errors.push('Зарплата: положительное число');
  if (!RE_DATE.test(body.hire_date || '')) errors.push('Дата приёма: формат ГГГГ-ММ-ДД');
  return errors;
}

const SELECT_ALL = `
  SELECT e.*, d.name AS department, p.name AS position
  FROM employees e
  JOIN departments d ON d.id = e.department_id
  JOIN positions p ON p.id = e.position_id`;

// ---------- API ----------

// Список сотрудников с фильтрами по отделу/должности и поиском по ФИО
app.get('/api/employees', (req, res) => {
  const { department, position, search } = req.query;
  const where = [];
  const params = [];
  if (department) { where.push('e.department_id = ?'); params.push(Number(department)); }
  if (position) { where.push('e.position_id = ?'); params.push(Number(position)); }
  if (search) { where.push('LOWER(e.fio) LIKE ?'); params.push('%' + search.toLowerCase() + '%'); }
  const sql = SELECT_ALL + (where.length ? ' WHERE ' + where.join(' AND ') : '') + ' ORDER BY e.id';
  res.json(db.prepare(sql).all(...params));
});

// Один сотрудник
app.get('/api/employees/:id', (req, res) => {
  const row = db.prepare(SELECT_ALL + ' WHERE e.id = ?').get(Number(req.params.id));
  if (!row) return res.status(404).json({ error: 'Сотрудник не найден' });
  res.json(row);
});

// Справочники
app.get('/api/departments', (req, res) => res.json(db.prepare('SELECT * FROM departments ORDER BY name').all()));
app.get('/api/positions', (req, res) => res.json(db.prepare('SELECT * FROM positions ORDER BY name').all()));

// Создание сотрудника
app.post('/api/employees', (req, res) => {
  const errors = validate(req.body);
  if (errors.length) return res.status(400).json({ errors });
  const b = req.body;
  const info = db.prepare(`
    INSERT INTO employees (fio, birth_date, passport, contact, address, department_id, position_id, salary, hire_date, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')
  `).run(b.fio.trim(), b.birth_date, b.passport, b.contact, b.address.trim(),
         Number(b.department_id), Number(b.position_id), Number(b.salary), b.hire_date);
  const row = db.prepare(SELECT_ALL + ' WHERE e.id = ?').get(Number(info.lastInsertRowid));
  res.status(201).json(row);
});

// Редактирование — запрещено уволенным
app.put('/api/employees/:id', (req, res) => {
  const id = Number(req.params.id);
  const emp = db.prepare('SELECT * FROM employees WHERE id = ?').get(id);
  if (!emp) return res.status(404).json({ error: 'Сотрудник не найден' });
  if (emp.status === 'fired') return res.status(409).json({ error: 'Сотрудник уволен: редактирование запрещено' });
  const errors = validate(req.body);
  if (errors.length) return res.status(400).json({ errors });
  const b = req.body;
  db.prepare(`
    UPDATE employees SET fio = ?, birth_date = ?, passport = ?, contact = ?, address = ?,
      department_id = ?, position_id = ?, salary = ?, hire_date = ?
    WHERE id = ?
  `).run(b.fio.trim(), b.birth_date, b.passport, b.contact, b.address.trim(),
         Number(b.department_id), Number(b.position_id), Number(b.salary), b.hire_date, id);
  res.json(db.prepare(SELECT_ALL + ' WHERE e.id = ?').get(id));
});

// Увольнение: запись остается, ставим метку и дату
app.post('/api/employees/:id/fire', (req, res) => {
  const id = Number(req.params.id);
  const emp = db.prepare('SELECT * FROM employees WHERE id = ?').get(id);
  if (!emp) return res.status(404).json({ error: 'Сотрудник не найден' });
  if (emp.status === 'fired') return res.status(409).json({ error: 'Сотрудник уже уволен' });
  db.prepare("UPDATE employees SET status = 'fired', fired_at = ? WHERE id = ?")
    .run(new Date().toISOString().slice(0, 10), id);
  res.json(db.prepare(SELECT_ALL + ' WHERE e.id = ?').get(id));
});

app.listen(PORT, () => console.log(`Сервер запущен: http://localhost:${PORT}`));
