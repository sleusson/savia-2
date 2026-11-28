import { loadPhotoImage } from '../lib/photo-image';

export async function verifyPhotoImageFallback() {
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 24;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No se pudo preparar la prueba de imagen.');
  context.fillStyle = '#42a44f';
  context.fillRect(0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(
    result => result ? resolve(result) : reject(new Error('No se pudo crear el JPEG de prueba.')), 'image/jpeg',
  ));
  const nativeCreate = globalThis.createImageBitmap;
  try {
    const native = await loadPhotoImage(blob);
    context.drawImage(native.source, 0, 0);
    const expected = context.getImageData(0, 0, canvas.width, canvas.height).data;
    native.close();
    globalThis.createImageBitmap = async () => { throw new DOMException('Simulated Safari Blob decode failure', 'InvalidStateError'); };
    const fallback = await loadPhotoImage(blob);
    if (fallback.width !== 32 || fallback.height !== 24) throw new Error('Dimensiones incorrectas en la ruta alternativa.');
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(fallback.source, 0, 0);
    fallback.close();
    const actual = context.getImageData(0, 0, canvas.width, canvas.height).data;
    if (actual.some((value, index) => value !== expected[index])) throw new Error('El JPEG alternativo cambió los píxeles.');
    let failed = false;
    try { await loadPhotoImage(new Blob(['not a JPEG'], { type: 'image/jpeg' })); }
    catch (error) {
      failed = error instanceof Error && error.message.includes('No se pudo leer la fotografía original') &&
        error.message.includes('Simulated Safari Blob decode failure');
    }
    if (!failed) throw new Error('La imagen inválida no produjo un error explícito.');
    return { safariFallback: true, pixelsUnchanged: true, invalidImageRejected: true };
  } finally {
    globalThis.createImageBitmap = nativeCreate;
  }
}
