const defaultBucket = 'aniversario-fotos';
const maxBytes = 50 * 1024 * 1024;
const formats = new Map([
  ['image/jpeg', 'jpg'], ['image/png', 'png'], ['image/webp', 'webp'],
  ['image/gif', 'gif'], ['image/avif', 'avif'], ['image/heic', 'heic'], ['image/heif', 'heif']
]);

export async function connectGallery({ client, panel, onPhotos, bucket = defaultBucket, folder = '', requiresAuth = false, publicRead = false }) {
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
      ['Samuelt5387@gmail.com','Torreslinux2@gmail.com','rodriguezpovedaval@gmail.com','danavalentina2711@gmail.com']
        .map(email => '<option value="' + email + '">' + email + '</option>').join('');
    emailField.replaceWith(selector);
  }
  const storage = client.storage.from(bucket);
  const prefix = folder && !folder.endsWith('/') ? folder + '/' : folder;
  const rootPrefix = prefix ? prefix.replace(/^\/+|\/+$/g, '').replaceAll('/', '-') + '-' : '';
  let sessionVersion = 0;

  async function listFiles(path, onlyPrefix = '') {
    const files = [];
    const limit = 100;
    for (let offset = 0; ; offset += limit) {
      const { data, error } = await storage.list(path, {limit, offset, sortBy:{column:'name',order:'asc'}});
      if (error) throw error;
      files.push(...data
        .filter(file => file.id && /\.(jpg|png|webp|gif|avif|heic|heif)$/i.test(file.name))
        .filter(file => !onlyPrefix || file.name.startsWith(onlyPrefix))
        .map(file => ({file, path:path + file.name})));
      if (data.length < limit) break;
    }
    return files;
  }

  async function refresh() {
    let files = [];
    try { files = await listFiles(prefix); }
    catch (error) {
      if (!rootPrefix) throw error;
    }
    if (rootPrefix) {
      try { files.push(...await listFiles('', rootPrefix)); } catch {}
    }
    const unique = [...new Map(files.map(entry => [entry.path, entry])).values()]
      .sort((left,right) => (right.file.created_at || '').localeCompare(left.file.created_at || ''));
    const photos = await Promise.all(unique.map(async entry => {
      if (publicRead) {
        const {data} = storage.getPublicUrl(entry.path);
        return data?.publicUrl ? {src:data.publicUrl,alt:'Foto de nuestros recuerdos'} : null;
      }
      const {data,error} = await storage.createSignedUrl(entry.path, 60 * 60);
      return error || !data?.signedUrl ? null : {src:data.signedUrl,alt:'Foto de nuestros recuerdos'};
    }));
    onPhotos(photos.filter(Boolean));
  }

  async function updateSession(session) {
    const version = ++sessionVersion;
    signIn.hidden = Boolean(session);
    signOut.hidden = !session;
    upload.hidden = true;
    if (!session) return;
    const {data,error} = await client.rpc('can_upload_anniversary_photo');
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
      const {error} = await client.auth.signInWithPassword({email:signIn.elements.email.value.trim(),password:signIn.elements.password.value});
      status.textContent = error ? 'No pudimos iniciar sesión. Revisa tu correo y contraseña.' : 'Sesión iniciada.';
      if (!error) signIn.reset();
    } catch { status.textContent = 'No pudimos conectar. Inténtalo de nuevo.'; }
    finally { loginButton.disabled = false; }
  });

  signOut.addEventListener('click', async () => {
    const {error} = await client.auth.signOut();
    status.textContent = error ? 'No pudimos cerrar la sesión.' : 'Sesión cerrada.';
  });

  upload.addEventListener('submit', async event => {
    event.preventDefault();
    const files = [...picker.files];
    if (!files.length) return;
    if (files.some(file => !formats.has(file.type) || file.size === 0 || file.size > maxBytes)) {
      status.textContent = 'Elige fotos JPG, PNG, WebP, GIF, AVIF, HEIC o HEIF de hasta 50 MB cada una.';
      return;
    }
    submit.disabled = true; picker.disabled = true;
    let saved = 0; let usedFallback = false; let lastError = '';
    try {
      for (const file of files) {
        status.textContent = `Subiendo foto ${saved + 1} de ${files.length}…`;
        const filename = crypto.randomUUID() + '.' + formats.get(file.type);
        let result = await storage.upload(prefix + filename, file, {contentType:file.type,upsert:false});
        if (result.error && rootPrefix) {
          result = await storage.upload(rootPrefix + filename, file, {contentType:file.type,upsert:false});
          usedFallback = !result.error;
        }
        if (result.error) { lastError = result.error.message || result.error.name || 'rechazo del almacenamiento'; throw result.error; }
        saved++;
      }
    } catch {
      status.textContent = `Se guardaron ${saved} de ${files.length} fotos. ${lastError ? 'Motivo: ' + lastError : 'Selecciona de nuevo las que faltan.'}`;
    } finally {
      upload.reset(); submit.disabled = false; picker.disabled = false;
    }
    if (saved) {
      try {
        await refresh();
        if (saved === files.length) status.textContent = usedFallback
          ? `${saved} fotos publicadas y guardadas en el álbum.`
          : (saved === 1 ? 'Foto publicada.' : `${saved} fotos publicadas.`);
      } catch { status.textContent = `${saved} fotos guardadas. Recarga el álbum para verlas.`; }
    }
  });

  const {data:current} = await client.auth.getSession();
  await updateSession(current?.session || null);
  client.auth.onAuthStateChange((_event,session) => {
    setTimeout(async () => {
      await updateSession(session);
      if (session || !requiresAuth || publicRead) {
        try { await refresh(); } catch { status.textContent = requiresAuth ? 'No pudimos cargar este álbum todavía.' : 'No pudimos cargar la galería.'; }
      } else onPhotos([]);
    },0);
  });
  if (current?.session || !requiresAuth || publicRead) {
    try { await refresh(); } catch { status.textContent = requiresAuth ? 'No pudimos cargar este álbum.' : 'No pudimos cargar la galería.'; }
  } else onPhotos([]);
}
