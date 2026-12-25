export const MAX_PHOTOS = 10;
export const MAX_PHOTO_BYTES = 100 * 1024 * 1024;
export const PHOTO_SIZE_ERROR = 'Photo attachments cannot exceed 100 MB in total.';

export function isPhoto(name, type) {
    return type.startsWith('image/') || ((!type || type === 'application/octet-stream') &&
        /\.(avif|bmp|gif|heic|heif|ico|jpe?g|jfif|png|svg|tiff?|webp)$/iu.test(name));
}
