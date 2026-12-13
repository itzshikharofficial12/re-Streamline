import {
  Code2,
  FlaskConical,
  Gamepad2,
  GraduationCap,
  Mic2,
  Music2,
  Palette,
  Tag,
  Trophy,
  type LucideIcon
} from 'lucide-react';

/** Icon + accent per category slug (falls back to a tag for categories added later). */
const META: Record<string, { icon: LucideIcon; tint: string }> = {
  art: { icon: Palette, tint: '#e8648c' },
  education: { icon: GraduationCap, tint: '#6fb1ee' },
  gaming: { icon: Gamepad2, tint: '#a394f0' },
  music: { icon: Music2, tint: '#f2a33a' },
  science: { icon: FlaskConical, tint: '#4fb99f' },
  sports: { icon: Trophy, tint: '#ef7d4d' },
  talk: { icon: Mic2, tint: '#d58ce0' },
  tech: { icon: Code2, tint: '#5fc4e0' }
};

export function categoryMeta(slug: string): { icon: LucideIcon; tint: string } {
  return META[slug] ?? { icon: Tag, tint: '#8a8aa0' };
}
