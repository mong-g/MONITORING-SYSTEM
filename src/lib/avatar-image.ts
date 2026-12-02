import sharp from 'sharp';
import { AVATAR_PHOTO_LIMIT } from './account-avatar.ts';

// Decode and re-encode every upload: only a small raster image reaches storage.
export async function normalizeAvatarPhoto(photo: string) {
  const image = sharp(Buffer.from(photo.split(',')[1], 'base64'), {
    limitInputPixels: 512 * 512,
    failOn: 'warning',
  });
  const meta = await image.metadata();
  if (meta.format !== 'jpeg' || (meta.pages || 1) !== 1) throw new Error('Invalid image.');
  const bytes = await image
    .rotate()
    .resize(96, 96, { fit: 'cover' })
    .jpeg({ quality: 75 })
    .toBuffer();
  const result = 'data:image/jpeg;base64,' + bytes.toString('base64');
  if (result.length > AVATAR_PHOTO_LIMIT) throw new Error('Image is too large.');
  return result;
}
