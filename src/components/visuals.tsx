import {
  Building2,
  Bus,
  BusFront,
  CarFront,
  Footprints,
  GraduationCap,
  Home,
  Landmark,
  Motorbike,
  Plane,
  ShoppingBag,
  TrainFront,
  TrainFrontTunnel,
  TramFront,
  type LucideIcon,
} from "lucide-react";
import type { LocationCategory, TravelMode } from "@/types/commute";

export interface ModeVisual {
  Icon: LucideIcon;
  label: string;
  /** Tinted tile classes (background + icon colour) for leg icons and timeline markers. */
  tile: string;
  /** Solid swatch colour for dots and accents. */
  dot: string;
}

export const MODE_VISUALS: Record<TravelMode, ModeVisual> = {
  walk: {
    Icon: Footprints,
    label: "Jalan kaki",
    tile: "bg-[#ede8dd] text-[#4d5b55]",
    dot: "#7d8a84",
  },
  motorcycle: {
    Icon: Motorbike,
    label: "Ojek motor",
    tile: "bg-[#fde3d7] text-[#b4421c]",
    dot: "#f26b3a",
  },
  car: {
    Icon: CarFront,
    label: "Mobil",
    tile: "bg-[#fcefd3] text-[#845608]",
    dot: "#e0a232",
  },
  rail: {
    Icon: TrainFront,
    label: "KRL",
    tile: "bg-[#d9ede4] text-[#153f35]",
    dot: "#153f35",
  },
  mrt: {
    Icon: TrainFrontTunnel,
    label: "MRT",
    tile: "bg-[#d9ede4] text-[#1d5646]",
    dot: "#2f6b57",
  },
  lrt: {
    Icon: TramFront,
    label: "LRT",
    tile: "bg-[#e3efdc] text-[#2c5a3c]",
    dot: "#4f8a5f",
  },
  bus: {
    Icon: BusFront,
    label: "Bus",
    tile: "bg-[#fcefd3] text-[#845608]",
    dot: "#d9942a",
  },
  feeder: {
    Icon: Bus,
    label: "Feeder",
    tile: "bg-[#e6f0e6] text-[#2f6b57]",
    dot: "#5b9279",
  },
};

export function modeVisual(mode: TravelMode): ModeVisual {
  return MODE_VISUALS[mode] ?? MODE_VISUALS.car;
}

export const CATEGORY_ICONS: Record<LocationCategory, LucideIcon> = {
  residential: Home,
  business: Building2,
  transit: TrainFront,
  campus: GraduationCap,
  landmark: Landmark,
  airport: Plane,
  mall: ShoppingBag,
};
