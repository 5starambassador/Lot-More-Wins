import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { MapPin, Store } from 'lucide-react';
import { Logo, Wordmark } from '../components/Brand';
import { useDocumentTitle } from '../components/Legal';
import { QrCode } from '../components/QrCode';
import { API_URL } from '../lib/app-links';

interface MerchantLinkData {
  merchant: { merchantCode: string; name: string; city: string | null };
  outlets: { name: string; address: string | null; logoUrl: string | null; discountPercentage: number }[];
}

type State = { status: 'loading' } | { status: 'ready'; data: MerchantLinkData } | { status: 'error'; message: string };

const pct = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(2).replace(/0$/, '')}%`;

/**
 * /m/:code — the page a merchant partner's QR or shared link opens on a guest's phone. It shows who
 * referred them and the discount at each outlet, and the QR again, large, for the cashier to scan
 * in the Outlet Admin app (the QR holds this page's own link).
 */
export default function MerchantLink() {
  const { code = '' } = useParams();
  const [state, setState] = useState<State>({ status: 'loading' });
  useDocumentTitle('Your Lot More Wins discount');

  useEffect(() => {
    const controller = new AbortController();
    fetch(`${API_URL}/merchant-link/${encodeURIComponent(code)}`, { signal: controller.signal })
      .then(async (res) => {
        const body = await res.json().catch(() => null);
        if (!res.ok || !body?.success) throw new Error(body?.message ?? 'This link is not active.');
        setState({ status: 'ready', data: body.data as MerchantLinkData });
      })
      .catch((err: Error) => {
        if (err.name !== 'AbortError') setState({ status: 'error', message: err.message || 'This link could not be opened.' });
      });
    return () => controller.abort();
  }, [code]);

  const best = state.status === 'ready' ? Math.max(0, ...state.data.outlets.map((o) => o.discountPercentage)) : 0;

  return (
    <div className="canvas-fill relative min-h-screen">
      <header className="relative mx-auto flex h-[4.5rem] max-w-stage items-center justify-between px-5 sm:px-8">
        <Link to="/" aria-label="Lot More Wins home">
          <Wordmark label="Merchant Partner" />
        </Link>
      </header>

      <main className="relative mx-auto max-w-md px-5 pb-16 pt-4 text-center sm:px-8">
        {state.status === 'loading' && <p className="py-24 text-ivory-muted">Opening your discount…</p>}

        {state.status === 'error' && (
          <div className="py-16">
            <Logo className="mx-auto h-16 w-16" />
            <h1 className="mt-6 text-2xl font-semibold">Link not active</h1>
            <p className="mt-3 font-light text-ivory-muted">
              {state.message.replace(/[.!]?$/, '.')} Ask the person who shared it for a new link.
            </p>
            <Link to="/" className="mt-8 inline-block text-sm text-gilt-bright underline-offset-4 hover:underline">
              About Lot More Wins
            </Link>
          </div>
        )}

        {state.status === 'ready' && (
          <>
            <p className="eyebrow">Referred by {state.data.merchant.name}</p>
            <h1 className="mt-3 text-3xl font-semibold leading-tight tracking-tight">
              {state.data.outlets.length > 0 ? (
                <>
                  <span className="text-gilt-gradient">{best > 0 ? `Up to ${pct(best)} off` : 'Your discount'}</span> your bill
                </>
              ) : (
                'Your Lot More Wins discount'
              )}
            </h1>
            <p className="mt-3 font-light text-ivory-muted">
              Show this QR at the counter before you pay. The cashier scans it and takes the discount off your bill.
            </p>

            <QrCode value={window.location.href.split(/[?#]/)[0]} className="mx-auto mt-8 w-72 max-w-full" />
            <p className="mt-3 font-mono text-sm tracking-widest text-ivory-soft">{state.data.merchant.merchantCode}</p>

            <section className="mt-10 text-left">
              <h2 className="text-sm font-medium uppercase tracking-[0.18em] text-gilt">Where it works</h2>
              {state.data.outlets.length === 0 ? (
                <p className="mt-3 font-light text-ivory-muted">No outlets are taking merchant referrals right now. Please check again soon.</p>
              ) : (
                <ul className="mt-4 space-y-3">
                  {state.data.outlets.map((o) => (
                    <li key={o.name} className="flex items-center gap-4 rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                      {o.logoUrl ? (
                        <img src={o.logoUrl} alt="" className="h-12 w-12 shrink-0 rounded-full bg-white object-cover" />
                      ) : (
                        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-gilt/40">
                          <Store className="h-5 w-5 text-gilt" />
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-ivory">{o.name}</p>
                        {o.address && (
                          <p className="mt-0.5 flex items-start gap-1 text-xs font-light text-ivory-muted">
                            <MapPin className="mt-0.5 h-3 w-3 shrink-0" />
                            <span className="line-clamp-2">{o.address}</span>
                          </p>
                        )}
                      </div>
                      <span className="shrink-0 text-lg font-semibold text-gilt-bright">{pct(o.discountPercentage)} off</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="mt-10 rounded-2xl border border-gilt/30 bg-white/[0.04] p-5 text-left">
              <h2 className="text-lg font-semibold">Come here often?</h2>
              <p className="mt-2 text-sm font-light text-ivory-muted">
                Get your own Lot More Wins partner app: discounts on your bills, and rewards when friends use your QR.
              </p>
              <Link to="/download" className="btn-gold mt-5 w-full justify-center">
                Join Lot More Wins
              </Link>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
