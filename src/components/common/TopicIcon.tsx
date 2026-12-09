import {
  BookOpen,
  Cpu,
  Film,
  Gamepad2,
  Globe,
  MapPin,
  Palette,
  Smile,
} from "lucide-react";
import type { TopicCategory } from "@/config/topics";

export function TopicIcon({
  icon,
  className = "h-4 w-4",
}: {
  icon: TopicCategory["icon"];
  className?: string;
}) {
  switch (icon) {
    case "gamepad-2":
      return <Gamepad2 className={className} />;
    case "cpu":
      return <Cpu className={className} />;
    case "palette":
      return <Palette className={className} />;
    case "film":
      return <Film className={className} />;
    case "smile":
      return <Smile className={className} />;
    case "globe":
      return <Globe className={className} />;
    case "map-pin":
      return <MapPin className={className} />;
    case "book-open":
      return <BookOpen className={className} />;
  }
}
