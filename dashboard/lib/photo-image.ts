export type PhotoImage = {
  source: CanvasImageSource;
  width: number;
  height: number;
  close: () => void;
};

function loadImage(url: string, release: () => void): Promise<PhotoImage> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      image.onload = image.onerror = null;
      image.removeAttribute('src');
      release();
    };
    // Use the load event: some Safari versions reject decode() for a displayable image.
    image.onload = () => {
      if (!image.naturalWidth || !image.naturalHeight) {
        close();
        reject(new Error('La imagen no tiene dimensiones válidas.'));
        return;
      }
      image.onload = image.onerror = null;
      resolve({ source: image, width: image.naturalWidth, height: image.naturalHeight, close });
    };
    image.onerror = () => {
      close();
      reject(new Error('El navegador no pudo cargar la imagen.'));
    };
    image.src = url;
  });
}

function readImageDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === 'string'
      ? resolve(reader.result) : reject(new Error('La fotografía no contiene datos legibles.'));
    reader.onerror = () => reject(reader.error ?? new Error('No se pudieron leer los bytes de la fotografía.'));
    reader.onabort = () => reject(new Error('La lectura de la fotografía fue interrumpida.'));
    reader.readAsDataURL(blob);
  });
}

export async function loadPhotoImage(blob: Blob): Promise<PhotoImage> {
  try {
    const bitmap = await createImageBitmap(blob);
    return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
  } catch (bitmapError) {
    try {
      const url = URL.createObjectURL(blob);
      // Keep the URL alive until the caller finishes drawing the image.
      return await loadImage(url, () => URL.revokeObjectURL(url));
    } catch (imageError) {
      try {
        // Bypass the Blob URL registry without re-encoding or changing the original pixels.
        return await loadImage(await readImageDataUrl(blob), () => {});
      } catch (dataError) {
        throw new Error('No se pudo leer la fotografía original. Vuelve a intentarlo; si el archivo guardado sigue sin poder leerse, usa «Restaurar foto desde una copia» con su JPEG original o toma una nueva captura.', {
          cause: new AggregateError([bitmapError, imageError, dataError], 'Fallaron las rutas de lectura de la fotografía.'),
        });
      }
    }
  }
}
