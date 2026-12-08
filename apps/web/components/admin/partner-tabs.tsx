'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';

/** Sub-pages of the Partners listing. */
export function PartnerTabs() {
  const pathname = usePathname();
  const tabs = [
    { href: '/partners', label: 'All partners', active: pathname === '/partners' },
    { href: '/partners/birthdays', label: 'Today’s birthdays', active: pathname.startsWith('/partners/birthdays') },
  ];
  return (
    <nav aria-label="Partner sections" className="mb-6 flex gap-1 border-b border-stone-200">
      {tabs.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          aria-current={t.active ? 'page' : undefined}
          className={cn(
            '-mb-px border-b-2 px-3 py-2 text-[13px] font-medium transition-colors',
            t.active ? 'border-maroon-700 text-maroon-800' : 'border-transparent text-stone-500 hover:text-stone-800'
          )}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
