'use client';

import {
  Armchair,
  Baby,
  BookOpen,
  Car,
  CookingPot,
  Dumbbell,
  Footprints,
  Gem,
  Gift,
  Headphones,
  HeartPulse,
  LayoutGrid,
  Laptop,
  MonitorSmartphone,
  type LucideIcon,
  PawPrint,
  Shirt,
  ShoppingBasket,
  Smartphone,
  Sofa,
  Sparkles,
  ToyBrick,
  Tv,
  Watch,
  Wrench,
} from 'lucide-react';
import Link from 'next/link';
import { cn } from '@/shared/lib/cn';
import { tintFor } from '../lib/format';

/** Category names are typed by staff; common words (English and Amharic) pick a fitting icon. */
const ICONS: Array<[RegExp, LucideIcon]> = [
  [/phone|mobile|ስልክ/i, Smartphone],
  [/laptop|computer|pc\b|ኮምፒውተር/i, Laptop],
  [/\btv\b|television|ቴሌቪዥን/i, Tv],
  [/audio|headphone|speaker|music/i, Headphones],
  [/watch|ሰዓት/i, Watch],
  [/electronic|ኤሌክትሮኒክ/i, MonitorSmartphone],
  [/shoe|footwear|ጫማ/i, Footprints],
  [/fashion|cloth|apparel|wear|dress|shirt|ልብስ/i, Shirt],
  [/furniture|ዕቃ ቤት/i, Armchair],
  [/home|house|living|sofa|ቤት/i, Sofa],
  [/kitchen|cook|appliance|ማብሰያ/i, CookingPot],
  [/food|grocer|super ?market|beverage|drink|ምግብ/i, ShoppingBasket],
  [/beauty|cosmetic|makeup|skin|hair|ውበት/i, Sparkles],
  [/health|pharma|medic|ጤና/i, HeartPulse],
  [/sport|fitness|gym|ስፖርት/i, Dumbbell],
  [/baby|kid|child|ሕፃን|ልጅ/i, Baby],
  [/toy|game|መጫወቻ/i, ToyBrick],
  [/book|station|education|መጽሐፍ/i, BookOpen],
  [/jewel|gold|ጌጣጌጥ/i, Gem],
  [/\bcars?\b|automotive|vehicle|መኪና/i, Car],
  [/tool|hardware|construction|መሣሪያ/i, Wrench],
  [/gift|ስጦታ/i, Gift],
  [/livestock|animal|cattle|goat|sheep|poultry|\bpets?\b|ከብት|እንስሳ|በግ|ፍየል/i, PawPrint],
];

export function categoryIcon(name: string): LucideIcon {
  return ICONS.find(([pattern]) => pattern.test(name))?.[1] ?? LayoutGrid;
}

/** A category as a compact pill: a small tinted icon and the name on one line. */
export function CategoryChip({
  name,
  href,
  icon,
  tint,
}: Readonly<{ name: string; href: string; icon?: LucideIcon; tint?: string }>) {
  const Icon = icon ?? categoryIcon(name);
  return (
    <Link
      href={href}
      className="inline-flex h-11 shrink-0 items-center gap-2.5 rounded-full bg-white py-1 pl-1 pr-4 text-sm font-semibold text-stone-800 ring-1 ring-stone-200 transition hover:-translate-y-0.5 hover:shadow-md hover:ring-stone-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-shop-deep"
    >
      <span
        className={cn(
          'flex h-9 w-9 shrink-0 items-center justify-center rounded-full',
          tint ?? tintFor(name),
        )}
        aria-hidden
      >
        <Icon className="h-[18px] w-[18px]" strokeWidth={1.8} />
      </span>
      <span className="whitespace-nowrap">{name}</span>
    </Link>
  );
}

/** Placeholder pills while the catalog loads, so the row doesn't push the page down when it arrives. */
export function CategoryChipsSkeleton() {
  return (
    <div className="flex gap-2.5 overflow-hidden" aria-hidden>
      {[28, 24, 32, 26, 30].map((w, i) => (
        <span
          key={i}
          className="h-11 shrink-0 animate-pulse rounded-full bg-stone-200/70"
          style={{ width: `${w * 4}px` }}
        />
      ))}
    </div>
  );
}
