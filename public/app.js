const api = (url, opts) => fetch(url, opts).then(r => r.json().then(d => r.ok ? d : Promise.reject(d)));

let departments = [];
let positions = [];
let editingId = null;

// ---------- Маски ввода ----------
const passportInput = document.querySelector('input[name="passport"]');
passportInput.addEventListener('input', () => {
  let v = passportInput.value.replace(/\D/g, '').slice(0, 10);
  if (v.length > 4) v = v.slice(0, 4) + ' ' + v.slice(4);
  passportInput.value = v;
});

const contactInput = document.querySelector('input[name="contact"]');
contactInput.addEventListener('input', () => {
  let v = contactInput.value.replace(/\D/g, '');
  if (v.startsWith('8')) v = '7' + v.slice(1);
  v = v.slice(0, 11);
  if (!v.startsWith('7')) v = '7' + v;
  let out = '+7';
  if (v.length > 1) out += ' (' + v.slice(1, 4);
  if (v.length >= 5) out += ') ' + v.slice(4, 7);
  if (v.length >= 8) out += '-' + v.slice(7, 9);
  if (v.length >= 10) out += '-' + v.slice(9, 11);
  contactInput.value = out;
});

// ---------- Загрузка данных ----------
function fillSelect(select, items, emptyLabel) {
  select.innerHTML = `<option value="">${emptyLabel}</option>` +
    items.map(i => `<option value="${i.id}">${i.name}</option>`).join('');
}

async function loadReference() {
  [departments, positions] = await Promise.all([api('/api/departments'), api('/api/positions')]);
  fillSelect(document.getElementById('filterDepartment'), departments, 'Все отделы');
  fillSelect(document.getElementById('filterPosition'), positions, 'Все должности');
  const form = document.getElementById('employeeForm');
  fillSelect(form.department_id, departments, 'Выберите отдел');
  fillSelect(form.position_id, positions, 'Выберите должность');
}

async function loadEmployees() {
  const params = new URLSearchParams();
  const dep = document.getElementById('filterDepartment').value;
  const pos = document.getElementById('filterPosition').value;
  const search = document.getElementById('search').value.trim();
  if (dep) params.set('department', dep);
  if (pos) params.set('position', pos);
  if (search) params.set('search', search);
  const list = await api('/api/employees?' + params.toString());
  const tbody = document.querySelector('#employeesTable tbody');
  tbody.innerHTML = list.map(e => `
    <tr class="${e.status === 'fired' ? 'fired' : ''}">
      <td>${e.fio}</td>
      <td>${e.birth_date}</td>
      <td>${e.passport}</td>
      <td>${e.contact}</td>
      <td>${e.address}</td>
      <td>${e.department}</td>
      <td>${e.position}</td>
      <td>${Number(e.salary).toLocaleString('ru-RU')} ₽</td>
      <td>${e.hire_date}</td>
      <td>${e.status === 'fired'
        ? `<span class="badge fired">Уволен${e.fired_at ? ' ' + e.fired_at : ''}</span>`
        : '<span class="badge active">Работает</span>'}</td>
      <td>${e.status === 'fired'
        ? '<span class="badge fired">Редактирование недоступно</span>'
        : `<button class="btn" data-edit="${e.id}">Редактировать</button>
           <button class="btn btn-danger" data-fire="${e.id}">Уволить</button>`}</td>
    </tr>`).join('');
}

// ---------- Модальное окно ----------
const modal = document.getElementById('modal');
const form = document.getElementById('employeeForm');

function openModal(employee) {
  form.reset();
  form.querySelector('.form-error')?.remove();
  form.querySelectorAll('input, select').forEach(el => el.disabled = false);
  if (employee) {
    document.getElementById('modalTitle').textContent = 'Редактирование сотрудника';
    editingId = employee.id;
    form.fio.value = employee.fio;
    form.birth_date.value = employee.birth_date;
    form.passport.value = employee.passport;
    form.contact.value = employee.contact;
    form.address.value = employee.address;
    form.department_id.value = employee.department_id;
    form.position_id.value = employee.position_id;
    form.salary.value = employee.salary;
    form.hire_date.value = employee.hire_date;
  } else {
    document.getElementById('modalTitle').textContent = 'Новый сотрудник';
    editingId = null;
  }
  modal.classList.remove('hidden');
}

document.getElementById('btnAdd').onclick = () => openModal(null);
document.getElementById('btnCancel').onclick = () => modal.classList.add('hidden');

form.onsubmit = async (ev) => {
  ev.preventDefault();
  const data = Object.fromEntries(new FormData(form));
  try {
    if (editingId) {
      await api('/api/employees/' + editingId, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    } else {
      await api('/api/employees', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    }
    modal.classList.add('hidden');
    loadEmployees();
  } catch (err) {
    let msg = err.errors ? err.errors.join('\n') : (err.error || 'Ошибка сохранения');
    form.querySelector('.form-error')?.remove();
    const div = document.createElement('div');
    div.className = 'form-error';
    div.textContent = msg;
    form.prepend(div);
  }
};

// ---------- Действия в таблице ----------
document.querySelector('#employeesTable tbody').addEventListener('click', async (ev) => {
  const editId = ev.target.dataset.edit;
  const fireId = ev.target.dataset.fire;
  if (editId) {
    const emp = await api('/api/employees/' + editId);
    openModal(emp);
  } else if (fireId) {
    if (confirm('Уволить сотрудника?')) {
      await api(`/api/employees/${fireId}/fire`, { method: 'POST' });
      loadEmployees();
    }
  }
});

// ---------- Фильтры и поиск ----------
['filterDepartment', 'filterPosition'].forEach(id => document.getElementById(id).addEventListener('change', loadEmployees));
document.getElementById('search').addEventListener('input', loadEmployees);

loadReference().then(loadEmployees);
