import { loadPhotoImage, type PhotoImage } from '../lib/photo-image';

function check(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}

export async function verifyPhotoImageFallback() {
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 24;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('No se pudo preparar la prueba de imagen.');
  context.fillStyle = '#42a44f';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = '#df6733';
  context.fillRect(0, 0, 13, 9);
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(
    result => result ? resolve(result) : reject(new Error('No se pudo crear el JPEG de prueba.')), 'image/jpeg',
  ));
  const originalBytes = new Uint8Array(await blob.arrayBuffer());
  const nativeCreate = globalThis.createImageBitmap;
  const nativeDecode = HTMLImageElement.prototype.decode;
  const nativeCreateUrl = URL.createObjectURL;
  const nativeRevokeUrl = URL.revokeObjectURL;
  const nativeRead = FileReader.prototype.readAsDataURL;
  const liveUrls = new Set<string>();
  let image: PhotoImage | undefined;
  try {
    image = await loadPhotoImage(blob);
    context.drawImage(image.source, 0, 0);
    const expected = context.getImageData(0, 0, canvas.width, canvas.height).data;
    image.close();
    const verifyPixels = (decoded: PhotoImage) => {
      check(decoded.width === 32 && decoded.height === 24, 'Dimensiones incorrectas en la ruta alternativa.');
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.drawImage(decoded.source, 0, 0);
      const actual = context.getImageData(0, 0, canvas.width, canvas.height).data;
      check(actual.every((value, index) => value === expected[index]), 'La ruta alternativa cambió los píxeles.');
    };
    globalThis.createImageBitmap = async () => { throw new DOMException('Simulated Safari Blob decode failure', 'InvalidStateError'); };
    HTMLImageElement.prototype.decode = async () => { throw new DOMException('Loading error', 'EncodingError'); };
    URL.createObjectURL = value => {
      const url = nativeCreateUrl(value);
      liveUrls.add(url);
      return url;
    };
    URL.revokeObjectURL = url => { liveUrls.delete(url); nativeRevokeUrl(url); };
    image = await loadPhotoImage(blob);
    check(liveUrls.size === 1, 'La URL se liberó antes de dibujar la imagen.');
    verifyPixels(image);
    image.close();
    image.close();
    check(Number(liveUrls.size) === 0, 'La URL temporal no se liberó.');

    // Reproduce failure of BOTH existing decoding paths, with readable JPEG bytes.
    URL.createObjectURL = () => 'blob:http://127.0.0.1/missing-photo-fixture';
    image = await loadPhotoImage(blob);
    verifyPixels(image);
    image.close();
    URL.createObjectURL = () => { throw new Error('Blob URL creation failed'); };
    image = await loadPhotoImage(blob);
    verifyPixels(image);
    image.close();

    let failed = false;
    try { await loadPhotoImage(new Blob(['not a JPEG'], { type: 'image/jpeg' })); }
    catch (error) {
      failed = error instanceof Error && error.message.includes('Restaurar foto desde una copia') &&
        error.cause instanceof AggregateError && error.cause.errors.length === 3;
    }
    check(failed, 'La imagen inválida no produjo un error con instrucciones de recuperación.');
    FileReader.prototype.readAsDataURL = () => { throw new DOMException('Unreadable stored file', 'NotReadableError'); };
    let unreadable = false;
    try { await loadPhotoImage(blob); } catch (error) {
      unreadable = error instanceof Error && error.message.includes('No se pudo leer la fotografía original');
    }
    check(unreadable, 'Un archivo ilegible no produjo un error explícito.');
    const currentBytes = new Uint8Array(await blob.arrayBuffer());
    check(currentBytes.every((value, index) => value === originalBytes[index]), 'Se modificó el JPEG original.');
    return { imageLoadFallback: true, dataUrlFallback: true, pixelsUnchanged: true,
      urlsReleased: true, corruptImageRejected: true, unreadableFileRejected: true };
  } finally {
    image?.close();
    for (const url of liveUrls) nativeRevokeUrl(url);
    globalThis.createImageBitmap = nativeCreate;
    HTMLImageElement.prototype.decode = nativeDecode;
    URL.createObjectURL = nativeCreateUrl;
    URL.revokeObjectURL = nativeRevokeUrl;
    FileReader.prototype.readAsDataURL = nativeRead;
  }
}
