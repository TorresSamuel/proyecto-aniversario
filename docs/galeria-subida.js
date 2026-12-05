const defaultBucket = 'aniversario-fotos';
const maxBytes = 15 * 1024 * 1024;
const formats = new Map([
  ['image/jpeg', 'jpg'], ['image/png', 'png'], ['image/webp', 'webp'],
  ['image/gif', 'gif'], ['image/avif', 'avif']
]);

export async function connectGallery({ client, panel, onPhotos, bucket = defaultBucket, folder = '', requiresAuth = false }) {
  const signIn = panel.querySelector('[data-sign-in]');
  const upload = panel.querySelector('[data-upload]');
  const status = panel.querySelector('[role="status"]');
  const signOut = panel.querySelector('[data-sign-out]');
  const picker = upload.elements.photos;
  const submit = upload.querySelector('button[type=submit]');
  const loginButton = signIn.querySelector('button[type=submit]');
  const emailField = signIn.elements.email;
  if (emailField && emailField.tagName === 'INPUT') {
    const selector = document.createElement('select');
    selector.name = 'email';
    selector.id = emailField.id;
    selector.autocomplete = 'username';
    selector.required = true;
    selector.innerHTML = '<option value="" selected disabled>Selecciona una cuenta autorizada</option>' +
      [
        'Samuelt5387@gmail.com',
        'Torreslinux2@gmail.com',
        'rodriguezpovedaval@gmail.com',
        'danavalentina2711@gmail.com'
      ].map(email => '<option value="' + email + '">' + email + '</option>').join('');
    emailField.replaceWith(selector);
  }
  const storage = client.storage.from(bucket);
  const prefix = folder && !folder.endsWith('/') ? folder + '/' : folder;
  let sessionVersion = 0;

  async function refresh() {
    const files = [];
    const limit = 100;
    for (let offset = 0; ; offset += limit) {
      const { data, error } = await storage.list(prefix, {
        limit, offset, sortBy: { column: 'name', order: 'asc' }
      });
      if (error) throw error;
      files.push(...data.filter(file => file.id && /\.(jpg|png|webp|gif|avif)$/i.test(file.name)));
      if (data.length < limit) break;
    }
    files.sort((left, right) => (right.created_at || '').localeCompare(left.created_at || ''));
    const photos = await Promise.all(files.map(async file => {
      const path = prefix + file.name;
      const { data, error } = await storage.createSignedUrl(path, 60 * 60);
      if (error || !data?.signedUrl) return null;
      return { src: data.signedUrl, alt: 'Foto de nuestros nueve meses' };
    }));
    onPhotos(photos.filter(Boolean));
  }

  async function updateSession(session) {
    const version = ++sessionVersion;
    signIn.hidden = Boolean(session);
    signOut.hidden = !session;
    upload.hidden = true;
    if (!session) return;
    const { data, error } = await client.rpc('can_upload_anniversary_photo');
    if (version !== sessionVersion) return;
    upload.hidden = data !== true;
    status.textContent = error ? 'No pudimos comprobar el permiso de subida.'
      : data ? 'Puedes elegir fotos desde este dispositivo.'
        : 'Este correo no tiene permiso para subir fotos.';
  }

  signIn.addEventListener('submit', async event => {
    event.preventDefault();
    loginButton.disabled = true;
    try {
      const { error } = await client.auth.signInWithPassword({
        email: signIn.elements.email.value.trim(),
        password: signIn.elements.password.value
      });
      if (error) status.textContent = 'No pudimos iniciar sesión. Revisa tu correo y contraseña.';
      else signIn.reset();
    } catch {
      status.textContent = 'No pudimos conectar. Inténtalo de nuevo.';
    } finally {
      loginButton.disabled = false;
    }
  });

  signOut.addEventListener('click', async () => {
    const { error } = await client.auth.signOut();
    status.textContent = error ? 'No pudimos cerrar la sesión.' : 'Sesión cerrada.';
  });

  upload.addEventListener('submit', async event => {
    event.preventDefault();
    const files = [...picker.files];
    if (!files.length) return;
    if (files.some(file => !formats.has(file.type) || file.size === 0 || file.size > maxBytes)) {
      status.textContent = 'Elige fotos JPG, PNG, WebP, GIF o AVIF de hasta 15 MB cada una.';
      return;
    }
    submit.disabled = true;
    picker.disabled = true;
    let saved = 0;
    try {
      for (const file of files) {
        status.textContent = `Subiendo foto ${saved + 1} de ${files.length}…`;
        const name = prefix + crypto.randomUUID() + '.' + formats.get(file.type);
        const { error } = await storage.upload(name, file, {
          contentType: file.type, upsert: false
        });
        if (error) throw error;
        saved++;
      }
    } catch {
      status.textContent = `Se guardaron ${saved} de ${files.length} fotos. Selecciona de nuevo las que faltan.`;
    } finally {
      upload.reset();
      submit.disabled = false;
      picker.disabled = false;
    }
    if (saved) {
      try {
        await refresh();
        if (saved === files.length) status.textContent = saved === 1 ? 'Foto publicada.' : `${saved} fotos publicadas.`;
      } catch {
        status.textContent = `Se guardaron ${saved} fotos. Recarga el álbum para verlas.`;
      }
    }
  });

  const { data: current } = await client.auth.getSession();
  await updateSession(current?.session || null);
  client.auth.onAuthStateChange((_event, session) => {
    setTimeout(async () => {
      await updateSession(session);
      if (session || !requiresAuth) {
        try { await refresh(); } catch { status.textContent = requiresAuth ? 'No pudimos cargar este álbum todavía.' : 'No pudimos cargar la galería.'; }
      } else onPhotos([]);
    }, 0);
  });
  if (current?.session || !requiresAuth) {
    try { await refresh(); } catch { status.textContent = requiresAuth ? 'No pudimos cargar este álbum.' : 'No pudimos cargar la galería.'; }
  } else onPhotos([]);
}
