'use client';

import { Package } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { PhoneVerification } from './phone-verification';
import { cardClass } from './ui';

/** A page that needs the shopper's phone asks for it in place (no separate sign-in page). */
export function SignInGate({ title, text }: Readonly<{ title: string; text: string }>) {
  return (
    <div className="mx-auto max-w-md px-4 py-12 sm:py-16">
      <div className={cn(cardClass, 'store-rise p-6 sm:p-8')}>
        <div className="mb-6 flex flex-col items-center text-center">
          <span className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-shop-soft text-shop-deep">
            <Package className="h-8 w-8" />
          </span>
          <h1 className="text-xl font-bold text-stone-900">{title}</h1>
          <p className="mt-1.5 text-sm text-stone-600">{text}</p>
        </div>
        <PhoneVerification autoFocus />
      </div>
    </div>
  );
}
