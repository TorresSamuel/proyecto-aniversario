const authorizedEmails = [
  'Samuelt5387@gmail.com',
  'Torreslinux2@gmail.com',
  'rodriguezpovedaval@gmail.com',
  'danavalentina2711@gmail.com'
];

export function connectNotes(client) {
  const table = () => client.from('anniversary_notes');
  const sections = [...document.querySelectorAll('[data-route]')];
  const boxes = new Map();
  let userId;
  let sessionVersion = 0;

  for (const section of sections) {
    const box = document.createElement('section');
    box.className = 'gallery-upload page-notes';
    box.innerHTML = `
      <h3>Notas de esta sección</h3>
      <form data-note-sign-in>
        <label>Correo autorizado
          <select name="email" autocomplete="username" required>
            <option value="" selected disabled>Selecciona una cuenta autorizada</option>
            ${authorizedEmails.map(email => `<option value="${email}">${email}</option>`).join('')}
          </select>
        </label>
        <label>Contraseña
          <input name="password" type="password" autocomplete="current-password" required>
        </label>
        <button class="btn primary" type="submit">Iniciar sesión para escribir</button>
      </form>
      <form data-note-form hidden>
        <div data-note-list></div>
        <label>Tu nota <textarea name="body" rows="3" maxlength="1500" required></textarea></label>
        <button class="btn primary" type="submit">Guardar nota</button>
        <button class="btn" type="button" data-cancel hidden>Cancelar edición</button>
      </form>
      <p role="status"></p>`;
    (section.querySelector('.wrap') || section).append(box);

    const signIn = box.querySelector('[data-note-sign-in]');
    const noteForm = box.querySelector('[data-note-form]');
    const list = box.querySelector('[data-note-list]');
    const status = box.querySelector('[role="status"]');
    const loginButton = signIn.querySelector('[type="submit"]');
    const submit = noteForm.querySelector('[type="submit"]');
    const cancel = noteForm.querySelector('[data-cancel]');
    let editing;

    function reset() {
      editing = undefined;
      noteForm.reset();
      cancel.hidden = true;
      submit.textContent = 'Guardar nota';
    }

    async function load() {
      const currentSession = sessionVersion;
      const { data, error } = await table().select('id, author, body')
        .eq('route', section.id).order('created_at', { ascending: false });
      if (currentSession !== sessionVersion) return;
      if (error) {
        status.textContent = 'No pudimos cargar las notas.';
        return;
      }
      const entries = data.map(note => {
        const entry = document.createElement('article');
        const content = document.createElement('p');
        content.textContent = note.body;
        entry.append(content);
        if (note.author === userId) {
          const edit = document.createElement('button');
          edit.className = 'btn';
          edit.type = 'button';
          edit.textContent = 'Editar nota';
          edit.addEventListener('click', () => {
            editing = note.id;
            noteForm.elements.body.value = note.body;
            noteForm.elements.body.focus();
            cancel.hidden = false;
            submit.textContent = 'Guardar cambios';
          });
          entry.append(edit);
        }
        return entry;
      });
      list.replaceChildren(...entries);
    }

    signIn.addEventListener('submit', async event => {
      event.preventDefault();
      loginButton.disabled = true;
      status.textContent = 'Comprobando acceso…';
      try {
        const { error } = await client.auth.signInWithPassword({
          email: signIn.elements.email.value,
          password: signIn.elements.password.value
        });
        status.textContent = error
          ? 'No pudimos iniciar sesión. Revisa la cuenta y la contraseña.'
          : 'Sesión iniciada.';
        if (!error) signIn.reset();
      } catch {
        status.textContent = 'No pudimos conectar. Inténtalo de nuevo.';
      } finally {
        loginButton.disabled = false;
      }
    });

    noteForm.addEventListener('submit', async event => {
      event.preventDefault();
      const body = noteForm.elements.body.value.trim();
      if (!body) return;
      submit.disabled = true;
      try {
        const currentSession = sessionVersion;
        const { error } = editing ? await table().update({body}).eq('id', editing)
          : await table().insert({route:section.id,body});
        if (currentSession !== sessionVersion) return;
        if (error) {
          status.textContent = 'No pudimos guardar la nota. Inténtalo de nuevo.';
          return;
        }
        reset();
        status.textContent = 'Nota guardada.';
        await load();
      } finally {
        submit.disabled = false;
      }
    });
    cancel.addEventListener('click', reset);
    boxes.set(section.id, {box, signIn, noteForm, list, status, load, reset});
  }

  async function updateSession(session) {
    const version = ++sessionVersion;
    userId = session?.user.id;
    for (const entry of boxes.values()) {
      entry.signIn.hidden = Boolean(session);
      entry.noteForm.hidden = true;
      entry.list.replaceChildren();
      entry.reset();
      if (!session) entry.status.textContent = 'Inicia sesión para escribir una nota.';
    }
    if (!userId) return;
    const {data, error} = await client.rpc('can_write_anniversary_note');
    if (version !== sessionVersion) return;
    if (error || data !== true) {
      for (const entry of boxes.values()) {
        entry.signIn.hidden = false;
        entry.status.textContent = 'Esta cuenta no tiene permiso para escribir notas.';
      }
      return;
    }
    for (const entry of boxes.values()) {
      entry.signIn.hidden = true;
      entry.noteForm.hidden = false;
    }
    loadCurrentRoute();
  }

  client.auth.onAuthStateChange((_event, session) => {
    setTimeout(() => updateSession(session), 0);
  });
  client.auth.getSession().then(({data}) => updateSession(data?.session || null));

  function loadCurrentRoute() {
    const entry = boxes.get(location.hash.slice(1)) || boxes.get('inicio');
    if (entry && !entry.noteForm.hidden) entry.load();
  }
  window.addEventListener('hashchange', loadCurrentRoute);
}
