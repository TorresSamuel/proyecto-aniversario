export function connectNotes(client) {
  const table = () => client.from('anniversary_notes');
  const sections = [...document.querySelectorAll('[data-route]')];
  const boxes = new Map();
  let userId;
  let sessionVersion = 0;

  for (const section of sections) {
    const box = document.createElement('section');
    box.className = 'gallery-upload page-notes';
    box.hidden = true;
    box.innerHTML = `
      <h3>Notas de esta sección</h3>
      <div data-note-list></div>
      <form>
        <label>Tu nota <textarea name="body" rows="3" maxlength="1500" required></textarea></label>
        <button class="btn primary" type="submit">Guardar nota</button>
        <button class="btn" type="button" data-cancel hidden>Cancelar edición</button>
      </form>
      <p role="status"></p>`;
    (section.querySelector('.wrap') || section).append(box);
    const form = box.querySelector('form');
    const list = box.querySelector('[data-note-list]');
    const status = box.querySelector('[role="status"]');
    const submit = form.querySelector('[type="submit"]');
    const cancel = form.querySelector('[data-cancel]');
    let editing;

    function reset() {
      editing = undefined;
      form.reset();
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
            form.elements.body.value = note.body;
            form.elements.body.focus();
            cancel.hidden = false;
            submit.textContent = 'Guardar cambios';
          });
          entry.append(edit);
        }
        return entry;
      });
      list.replaceChildren(...entries);
    }

    form.addEventListener('submit', async event => {
      event.preventDefault();
      const body = form.elements.body.value.trim();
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
    boxes.set(section.id, {box, list, status, load, reset});
  }

  client.auth.onAuthStateChange((_event, session) => {
    setTimeout(async () => {
      const version = ++sessionVersion;
      userId = session?.user.id;
      for (const entry of boxes.values()) {
        entry.box.hidden = true;
        entry.list.replaceChildren();
        entry.status.textContent = '';
        entry.reset();
      }
      if (!userId) return;
      const {data} = await client.rpc('can_write_anniversary_note');
      if (version !== sessionVersion || data !== true) return;
      for (const entry of boxes.values()) entry.box.hidden = false;
      loadCurrentRoute();
    },0);
  });

  function loadCurrentRoute() {
    const entry = boxes.get(location.hash.slice(1)) || boxes.get('inicio');
    if (entry && !entry.box.hidden) entry.load();
  }
  window.addEventListener('hashchange', loadCurrentRoute);
}

