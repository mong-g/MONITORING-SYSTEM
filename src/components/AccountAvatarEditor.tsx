'use client';
import { useRef, useState } from 'react';
import { Upload, Check } from 'lucide-react';
import AccountAvatar from './AccountAvatar';
import {
  AVATAR_ICONS,
  AVATAR_COLORS,
  AVATAR_PHOTO_LIMIT,
  DEFAULT_AVATAR,
  type AccountAvatar as AvatarValue,
} from '@/lib/account-avatar';

export default function AccountAvatarEditor({
  name,
  initial,
  busy,
  onSave,
  onCancel,
}: {
  name: string;
  initial?: AvatarValue;
  busy: boolean;
  onSave: (avatar: AvatarValue) => Promise<boolean>;
  onCancel: () => void;
}) {
  const [avatar, setAvatar] = useState<AvatarValue>(initial || DEFAULT_AVATAR);
  const [error, setError] = useState('');
  const [processing, setProcessing] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const request = useRef(0);
  const disabled = busy || processing;
  const color = avatar.kind === 'photo' ? 'gold' : avatar.color;
  async function upload(file?: File) {
    if (!file) return;
    const id = ++request.current;
    setError('');
    if (
      !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
      file.size > 5 * 1024 * 1024
    ) {
      setError('Choose a JPG, PNG, or WebP picture up to 5 MB.');
      return;
    }
    setProcessing(true);
    let image: ImageBitmap | undefined;
    try {
      image = await createImageBitmap(file);
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 96;
      const context = canvas.getContext('2d');
      if (!context) throw Error();
      const side = Math.min(image.width, image.height);
      context.fillStyle = '#202124';
      context.fillRect(0, 0, 96, 96);
      context.drawImage(
        image,
        (image.width - side) / 2,
        (image.height - side) / 2,
        side,
        side,
        0,
        0,
        96,
        96,
      );
      const photo = canvas.toDataURL('image/jpeg', 0.75);
      if (photo.length > AVATAR_PHOTO_LIMIT) throw Error();
      if (id === request.current) setAvatar({ kind: 'photo', photo });
    } catch {
      if (id === request.current)
        setError('This picture could not be read. Please choose another picture.');
    } finally {
      image?.close();
      if (id === request.current) setProcessing(false);
    }
  }
  return (
    <form
      className="form-body avatar-editor"
      onSubmit={(e) => {
        e.preventDefault();
        if (!disabled) void onSave(avatar);
      }}
    >
      <div className="avatar-preview">
        <AccountAvatar name={name} avatar={avatar} large />
        <div>
          <strong>{name}</strong>
          <p>Make this account your own.</p>
        </div>
      </div>
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}
      <fieldset disabled={disabled}>
        <legend>Choose an icon</legend>
        <div className="avatar-icon-grid">
          <button
            type="button"
            className={avatar.kind === 'initials' ? 'is-selected' : ''}
            aria-pressed={avatar.kind === 'initials'}
            aria-label="Use account initials"
            onClick={() => setAvatar({ kind: 'initials', color })}
          >
            <AccountAvatar name={name} avatar={{ kind: 'initials', color }} />
          </button>
          {AVATAR_ICONS.map((icon) => (
            <button
              type="button"
              key={icon}
              className={avatar.kind === 'icon' && avatar.icon === icon ? 'is-selected' : ''}
              aria-pressed={avatar.kind === 'icon' && avatar.icon === icon}
              aria-label={`Use ${icon} icon`}
              onClick={() => setAvatar({ kind: 'icon', icon, color })}
            >
              <AccountAvatar name={name} avatar={{ kind: 'icon', icon, color }} />
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset disabled={disabled || avatar.kind === 'photo'}>
        <legend>Icon color</legend>
        <div className="avatar-color-grid">
          {AVATAR_COLORS.map((tone) => (
            <button
              type="button"
              key={tone}
              className={`avatar-swatch avatar-color-${tone}`}
              aria-label={`Use ${tone} color`}
              aria-pressed={color === tone && avatar.kind !== 'photo'}
              onClick={() =>
                setAvatar((current) =>
                  current.kind === 'photo' ? current : { ...current, color: tone },
                )
              }
            >
              {color === tone && avatar.kind !== 'photo' && <Check size={18} />}
            </button>
          ))}
        </div>
      </fieldset>
      <div className="avatar-upload">
        <input
          ref={input}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          aria-label="Profile picture"
          disabled={disabled}
          onChange={(e) => {
            void upload(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        <button
          type="button"
          className="secondary"
          disabled={disabled}
          onClick={() => input.current?.click()}
        >
          <Upload size={16} />
          {processing ? 'Preparing picture…' : 'Upload a picture'}
        </button>
        <p>
          JPG, PNG, or WebP, up to 5 MB. Pictures are cropped to a square and resized automatically.
        </p>
      </div>
      <div className="form-actions">
        <button
          type="button"
          className="secondary"
          disabled={disabled}
          onClick={() => setAvatar(DEFAULT_AVATAR)}
        >
          Reset to initials
        </button>
        <button type="button" className="secondary" disabled={disabled} onClick={onCancel}>
          Cancel
        </button>
        <button className="primary" disabled={disabled}>
          {busy ? 'Saving…' : 'Save icon'}
        </button>
      </div>
    </form>
  );
}
