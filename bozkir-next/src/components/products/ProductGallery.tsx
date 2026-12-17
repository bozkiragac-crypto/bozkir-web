'use client';

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronLeft, ChevronRight, Expand } from 'lucide-react';
import { SmartImage } from '@/components/ui/SmartImage';
import { ImagePlaceholder } from '@/components/ui/ImagePlaceholder';
import { ImageLightbox, type LightboxItem } from '@/components/ui/ImageLightbox';
import { cn } from '@/lib/utils';
import { useDictionary } from '@/i18n/DictionaryProvider';

export function ProductGallery({ images, alt }: { images: string[]; alt: string }) {
  const { t } = useDictionary();
  const [active, setActive] = useState(0);
  const [broken, setBroken] = useState<Record<number, boolean>>({});
  const [lightbox, setLightbox] = useState<number | null>(null);
  const current = images[active];
  const showPlaceholder = !current || broken[active];

  // MasaÃ¼stÃ¼nde imleci takip eden bÃ¼yÃ¼teÃ§ (hover + reduced-motion guard'lÄ±).
  const stageRef = useRef<HTMLDivElement>(null);
  const canZoom = useRef(false);
  useEffect(() => {
    const fine = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    canZoom.current = fine && !reduced;
  }, []);
  const stageImg = () => stageRef.current?.querySelector('img') ?? null;
  const zoomEnter = () => {
    const img = stageImg();
    if (!canZoom.current || !img) return;
    img.style.transition = 'transform 0.35s var(--ease-out-expo)';
    img.style.transform = 'scale(1.8)';
  };
  const zoomMove = (e: React.MouseEvent) => {
    const img = stageImg();
    if (!canZoom.current || !img || !stageRef.current) return;
    const r = stageRef.current.getBoundingClientRect();
    const x = Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100));
    const y = Math.min(100, Math.max(0, ((e.clientY - r.top) / r.height) * 100));
    img.style.transformOrigin = `${x}% ${y}%`;
  };
  const zoomLeave = () => {
    const img = stageImg();
    if (!img) return;
    img.style.transition = 'transform 0.35s var(--ease-out-expo)';
    img.style.transform = '';
    img.style.transformOrigin = '';
  };

  // Mobil: kaydÄ±rmalÄ± (swipe) galeri.
  const mobileRef = useRef<HTMLDivElement>(null);
  // Programatik kaydÄ±rmadan sonra gelen eski `scroll` olaylarÄ± aktif gÃ¶rseli
  // geri yazmasÄ±n; gerÃ§ek kullanÄ±cÄ± etkileÅŸimi kilidi aÃ§ar.
  const scrollTarget = useRef<number | null>(null);
  const unlockScroll = () => {
    scrollTarget.current = null;
  };
  const onMobileScroll = () => {
    const el = mobileRef.current;
    if (!el || scrollTarget.current !== null) return;
    const idx = Math.round(el.scrollLeft / el.clientWidth);
    setActive((p) => (p === idx ? p : idx));
  };
  const scrollToSlide = (i: number) => {
    const el = mobileRef.current;
    if (!el) return;
    scrollTarget.current = i;
    el.scrollTo({ left: i * el.clientWidth, behavior: 'smooth' });
  };

  // SaÄŸ/sol dÃ¼ÄŸmeleri: aktif gÃ¶rseli deÄŸiÅŸtirir, mobilde kaydÄ±rmayÄ± da eÅŸitler.
  const goTo = (i: number) => {
    if (images.length < 2) return;
    const next = (i + images.length) % images.length;
    setActive(next);
    const el = mobileRef.current;
    if (el && el.clientWidth > 0) {
      scrollTarget.current = next;
      el.scrollTo({ left: next * el.clientWidth, behavior: 'smooth' });
    }
  };

  // Odak oklardayken klavye ile gezinme.
  const onKeyNav = (e: KeyboardEvent) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      goTo(active - 1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      goTo(active + 1);
    }
  };

  if (!images.length) {
    return (
      <div className="aspect-square overflow-hidden rounded-lg">
        <ImagePlaceholder label={t('catalog.imagePreparing')} />
      </div>
    );
  }

  const lightboxItems: LightboxItem[] = images.map((url, i) => ({
    url,
    alt: `${alt} â€” ${i + 1}`,
  }));

  return (
    <div>
      {/* Mobil: yatay kaydÄ±rmalÄ± galeri + nokta gÃ¶stergesi */}
      <div className="no-print lg:hidden">
        <div className="relative">
          <div
            ref={mobileRef}
            onScroll={onMobileScroll}
            onPointerDown={unlockScroll}
            onWheel={unlockScroll}
            className="flex snap-x snap-mandatory overflow-x-auto scroll-smooth [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {images.map((url, i) => (
              <button
                key={`${url}-${i}`}
                type="button"
                onClick={() => setLightbox(i)}
                aria-label={`${i + 1} / ${images.length} â€” ${t('home.gallery.expand')}`}
                className="relative aspect-square w-full flex-none snap-center overflow-hidden rounded-lg bg-transparent"
              >
                {!broken[i] ? (
                  <SmartImage
                    src={url}
                    alt={`${alt} â€” ${i + 1}`}
                    fill
                    loading={i === 0 ? 'eager' : 'lazy'}
                    sizes="100vw"
                    onError={() => setBroken((b) => ({ ...b, [i]: true }))}
                    className="object-contain"
                  />
                ) : (
                  <ImagePlaceholder label={t('catalog.imagePreparing')} />
                )}
              </button>
            ))}
          </div>
          {images.length > 1 && (
            <>
              <button
                type="button"
                onClick={() => goTo(active - 1)}
                onKeyDown={onKeyNav}
                aria-label={t('home.gallery.prevImage')}
                className="absolute start-2 top-1/2 z-10 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-background/85 text-foreground shadow-sm backdrop-blur"
              >
                <ChevronLeft className="h-5 w-5 rtl:-scale-x-100" />
              </button>
              <button
                type="button"
                onClick={() => goTo(active + 1)}
                onKeyDown={onKeyNav}
                aria-label={t('home.gallery.nextImage')}
                className="absolute end-2 top-1/2 z-10 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-background/85 text-foreground shadow-sm backdrop-blur"
              >
                <ChevronRight className="h-5 w-5 rtl:-scale-x-100" />
              </button>
            </>
          )}
        </div>
        {images.length > 1 && (
          <div className="mt-1 flex justify-center gap-0.5">
            {images.map((_, i) => (
              <button
                key={i}
                type="button"
                onClick={() => scrollToSlide(i)}
                aria-label={`${i + 1} / ${images.length}`}
                aria-current={i === active}
                className="flex h-11 min-w-6 items-center justify-center px-1.5"
              >
                <span
                  className={cn(
                    'h-1.5 rounded-full transition-all duration-300',
                    i === active ? 'w-6 bg-foreground' : 'w-1.5 bg-border-strong',
                  )}
                />
              </button>
            ))}
          </div>
        )}
      </div>

      {/* MasaÃ¼stÃ¼ (+ yazdÄ±rma): bÃ¼yÃ¼teÃ§li ana gÃ¶rsel + kÃ¼Ã§Ã¼k gÃ¶rseller */}
      <div className="hidden lg:block print:block">
        <div
          ref={stageRef}
          className="group relative aspect-square overflow-hidden rounded-lg bg-transparent print:aspect-auto print:h-[7cm]"
          onMouseEnter={zoomEnter}
          onMouseMove={zoomMove}
          onMouseLeave={zoomLeave}
        >
          {!showPlaceholder ? (
            <>
              <SmartImage
                key={current}
                src={current}
                alt={alt}
                fill
                priority={active === 0}
                fetchPriority={active === 0 ? 'high' : undefined}
                sizes="(max-width: 1024px) 100vw, 50vw"
                onError={() => setBroken((b) => ({ ...b, [active]: true }))}
                className="object-contain"
              />
              <button
                type="button"
                onClick={() => setLightbox(active)}
                aria-label={t('home.gallery.expand')}
                className="no-print absolute end-3 top-3 flex h-11 w-11 items-center justify-center rounded-full border border-border bg-background/85 text-foreground opacity-100 backdrop-blur transition hover:border-foreground md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100"
              >
                <Expand className="h-4 w-4" />
              </button>
            </>
          ) : (
            <ImagePlaceholder label={t('catalog.imagePreparing')} />
          )}

          {images.length > 1 && !showPlaceholder && (
            <>
              <button
                type="button"
                onClick={() => goTo(active - 1)}
                onKeyDown={onKeyNav}
                aria-label={t('home.gallery.prevImage')}
                className="no-print absolute start-3 top-1/2 z-10 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-background/85 text-foreground shadow-sm backdrop-blur transition hover:border-foreground"
              >
                <ChevronLeft className="h-5 w-5 rtl:-scale-x-100" />
              </button>
              <button
                type="button"
                onClick={() => goTo(active + 1)}
                onKeyDown={onKeyNav}
                aria-label={t('home.gallery.nextImage')}
                className="no-print absolute end-3 top-1/2 z-10 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-background/85 text-foreground shadow-sm backdrop-blur transition hover:border-foreground"
              >
                <ChevronRight className="h-5 w-5 rtl:-scale-x-100" />
              </button>
            </>
          )}
        </div>

        {images.length > 1 && (
          <ul className="no-print mt-4 flex flex-wrap gap-3">
            {images.map((url, i) => (
              <li key={`${url}-${i}`}>
                <button
                  type="button"
                  onClick={() => setActive(i)}
                  aria-label={`${i + 1} / ${images.length}`}
                  aria-current={i === active}
                  className={cn(
                    'relative block h-20 w-20 overflow-hidden rounded-md border bg-transparent transition-[border-color,transform] duration-300 ease-[var(--ease-out-expo)]',
                    i === active
                      ? 'border-foreground'
                      : 'border-border hover:-translate-y-0.5 hover:border-border-strong',
                  )}
                >
                  {!broken[i] ? (
                    <SmartImage
                      src={url}
                      alt=""
                      fill
                      sizes="80px"
                      onError={() => setBroken((b) => ({ ...b, [i]: true }))}
                      className="object-contain"
                    />
                  ) : (
                    <ImagePlaceholder iconClassName="h-4 w-4" />
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <ImageLightbox
        items={lightboxItems}
        index={lightbox}
        onClose={() => setLightbox(null)}
        onIndexChange={setLightbox}
      />
    </div>
  );
}
