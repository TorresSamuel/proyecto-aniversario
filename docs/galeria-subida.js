const bucket = 'aniversario-fotos';
const maxBytes = 15 * 1024 * 1024;
const formats = new Map([
  ['image/jpeg', 'jpg'], ['image/png', 'png'], ['image/webp', 'webp'],
  ['image/gif', 'gif'], ['image/avif', 'avif']
]);

export async function connectGallery({ client, panel, onPhotos }) {
  const signIn = panel.querySelector('[data-sign-in]');
  const upload = panel.querySelector('[data-upload]');
  const status = panel.querySelector('[role="status"]');
  const signOut = panel.querySelector('[data-sign-out]');
  const picker = upload.elements.photos;
  const submit = upload.querySelector('button[type=submit]');
  const loginButton = signIn.querySelector('button[type=submit]');
  const storage = client.storage.from(bucket);
  let sessionVersion = 0;

  async function refresh() {
    const photos = [];
    const limit = 100;
    for (let offset = 0; ; offset += limit) {
      const { data, error } = await storage.list('', {
        limit, offset, sortBy: { column: 'name', order: 'asc' }
      });
      if (error) throw error;
      photos.push(...data.filter(file => file.id && /\.(jpg|png|webp|gif|avif)$/i.test(file.name)));
      if (data.length < limit) break;
    }
    photos.sort((left, right) => (right.created_at || '').localeCompare(left.created_at || ''));
    onPhotos(photos.map(file => ({
      src: storage.getPublicUrl(file.name).data.publicUrl,
      alt: 'Foto de nuestra galería'
    })));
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
        const name = `${crypto.randomUUID()}.${formats.get(file.type)}`;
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
        status.textContent = `Se guardaron ${saved} fotos. Recarga la galería para verlas.`;
      }
    }
  });

  client.auth.onAuthStateChange((_event, session) => {
    setTimeout(() => updateSession(session), 0);
  });
  await refresh();
}

