export type PhotoImage = {
  source: CanvasImageSource;
  width: number;
  height: number;
  close: () => void;
};

export async function loadPhotoImage(blob: Blob): Promise<PhotoImage> {
  try {
    const bitmap = await createImageBitmap(blob);
    return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
  } catch (bitmapError) {
    // Safari can display a stored JPEG even when createImageBitmap cannot decode its Blob.
    const url = URL.createObjectURL(blob);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      if (!image.naturalWidth || !image.naturalHeight) throw new Error('La imagen no tiene dimensiones válidas.');
      return { source: image, width: image.naturalWidth, height: image.naturalHeight, close: () => {} };
    } catch (imageError) {
      const detail = imageError instanceof Error ? imageError.message : String(imageError);
      const original = bitmapError instanceof Error ? bitmapError.message : String(bitmapError);
      throw new Error(`No se pudo leer la fotografía original. ${detail} (createImageBitmap: ${original})`);
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}
