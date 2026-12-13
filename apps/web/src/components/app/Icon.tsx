import {
  Bell,
  ChartNoAxesColumn,
  Clapperboard,
  Compass,
  Copy,
  Eye,
  Flag,
  Heart,
  KeyRound,
  Layers,
  LayoutGrid,
  List,
  LogOut,
  Menu,
  MessageSquare,
  Mic,
  MicOff,
  Moon,
  Plus,
  Search,
  Settings,
  Settings2,
  Share2,
  Shield,
  SquareArrowOutUpRight,
  Sun,
  Trash2,
  Users,
  Video,
  VideoOff,
  WifiOff,
  type LucideIcon
} from 'lucide-react';

/** App icon names → lucide-react icons (one consistent, maintained set). */
const ICONS = {
  grid: LayoutGrid,
  compass: Compass,
  heart: Heart,
  browse: List,
  cam: Video,
  chart: ChartNoAxesColumn,
  film: Clapperboard,
  shield: Shield,
  bell: Bell,
  settings: Settings2,
  search: Search,
  sun: Sun,
  moon: Moon,
  menu: Menu,
  mic: Mic,
  micOff: MicOff,
  camOff: VideoOff,
  share: Share2,
  plus: Plus,
  gear: Settings,
  copy: Copy,
  key: KeyRound,
  msg: MessageSquare,
  logout: LogOut,
  external: SquareArrowOutUpRight,
  trash: Trash2,
  eye: Eye,
  users: Users,
  wifiOff: WifiOff,
  flag: Flag,
  layers: Layers
} satisfies Record<string, LucideIcon>;

export type IconName = keyof typeof ICONS;

export function Icon({
  name,
  size = 18,
  className = ''
}: {
  name: IconName;
  size?: number;
  className?: string;
}) {
  const Cmp = ICONS[name];
  return (
    <Cmp className={`sl-icon ${className}`} size={size} strokeWidth={1.8} aria-hidden="true" />
  );
}
