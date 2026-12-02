import {
  UserRound,
  ShieldCheck,
  Crown,
  Star,
  Heart,
  Sparkles,
  Coffee,
  BriefcaseBusiness,
  Monitor,
  Wrench,
  Flower2,
  Building2,
} from 'lucide-react';
import { DEFAULT_AVATAR, type AccountAvatar as AvatarValue } from '@/lib/account-avatar';
const icons = {
  user: UserRound,
  shield: ShieldCheck,
  crown: Crown,
  star: Star,
  heart: Heart,
  sparkles: Sparkles,
  coffee: Coffee,
  briefcase: BriefcaseBusiness,
  monitor: Monitor,
  wrench: Wrench,
  flower: Flower2,
  building: Building2,
};
export default function AccountAvatar({
  name,
  avatar = DEFAULT_AVATAR,
  large = false,
}: {
  name: string;
  avatar?: AvatarValue;
  large?: boolean;
}) {
  const Icon =
    avatar.kind === 'icon' ? icons[avatar.icon as keyof typeof icons] || UserRound : UserRound;
  return (
    <span
      className={`account-avatar ${large ? 'account-avatar-large' : ''} avatar-color-${avatar.kind === 'photo' ? 'gold' : avatar.color}`}
      aria-hidden="true"
    >
      {avatar.kind === 'photo' ? (
        <img src={avatar.photo} alt="" />
      ) : avatar.kind === 'icon' ? (
        <Icon size={large ? 32 : 18} />
      ) : (
        name
          .trim()
          .split(/\s+/)
          .map((s) => s[0])
          .slice(0, 2)
          .join('')
          .toUpperCase()
      )}
    </span>
  );
}
