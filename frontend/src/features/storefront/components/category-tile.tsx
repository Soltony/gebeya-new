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
];

export function categoryIcon(name: string): LucideIcon {
  return ICONS.find(([pattern]) => pattern.test(name))?.[1] ?? LayoutGrid;
}

export function CategoryTile({
  name,
  href,
  active,
  icon,
}: Readonly<{ name: string; href: string; active?: boolean; icon?: LucideIcon }>) {
  const Icon = icon ?? categoryIcon(name);
  return (
    <Link
      href={href}
      aria-current={active ? 'true' : undefined}
      className="group flex w-20 flex-col items-center gap-2 text-center focus-visible:outline-none sm:w-24"
    >
      <span
        className={cn(
          'flex h-16 w-16 items-center justify-center rounded-2xl ring-1 ring-stone-900/5 transition duration-300 group-hover:-translate-y-1 group-hover:shadow-lg group-focus-visible:ring-2 group-focus-visible:ring-shop-deep sm:h-20 sm:w-20',
          active ? 'bg-shop text-stone-900' : tintFor(name),
        )}
      >
        <Icon className="h-7 w-7 sm:h-8 sm:w-8" strokeWidth={1.6} />
      </span>
      <span className="line-clamp-2 text-xs font-medium leading-tight text-stone-700">{name}</span>
    </Link>
  );
}
