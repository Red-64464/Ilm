'use client';

import Image from 'next/image';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { BookOpenCheck, Sparkles } from 'lucide-react';

interface AuthFrameProps {
  title: string;
  subtitle: string;
  switchText: string;
  switchHref: string;
  switchLabel: string;
  children: ReactNode;
}

export default function AuthFrame({
  title,
  subtitle,
  switchText,
  switchHref,
  switchLabel,
  children,
}: AuthFrameProps) {
  return (
    <div className="h-dvh overflow-hidden bg-[#f6f8f7] text-[#101828]">
      <div className="grid h-dvh lg:grid-cols-[minmax(480px,0.92fr)_1.08fr]">
        <section className="flex h-dvh items-center justify-center px-3 py-3 sm:px-8 lg:px-12">
          <div className="w-full max-w-[450px] sm:max-w-[430px]">
            <div className="mb-4 flex flex-col items-center text-center sm:mb-6 lg:flex-row lg:items-center lg:gap-3 lg:text-left">
              <div className="relative mb-2 h-[68px] w-[68px] drop-shadow-[0_18px_34px_rgba(6,63,57,0.22)] lg:mb-0 lg:h-14 lg:w-14">
                <Image src="/ilmify-auth-logo.png" alt="Ilmify" fill sizes="68px" className="object-contain" priority />
              </div>
              <div>
                <p className="font-heading text-[2rem] font-semibold leading-none text-[#111827] lg:text-3xl">Ilmify</p>
                <p className="mt-1 text-xs font-medium text-[#667085]">Savoir pour s'elever</p>
              </div>
            </div>

            <div className="rounded-[26px] border border-[#e4e7ec] bg-white/92 p-6 shadow-[0_24px_80px_rgba(16,24,40,0.10)] backdrop-blur sm:rounded-[28px] sm:p-7 lg:border-0 lg:bg-transparent lg:p-0 lg:shadow-none">
              <div className="mb-5 text-center sm:mb-6 lg:text-left">
                <h1 className="text-[1.7rem] font-bold leading-tight tracking-[-0.02em] text-[#111827] sm:text-4xl">{title}</h1>
                <p className="mx-auto mt-2 max-w-sm text-[0.94rem] leading-5 text-[#667085] sm:text-sm sm:leading-6 lg:mx-0">{subtitle}</p>
              </div>

              {children}

              <p className="mt-5 text-center text-sm text-[#667085] sm:mt-6">
                {switchText}{' '}
                <Link href={switchHref} className="font-semibold text-[#00796b] transition-colors hover:text-[#005f55]">
                  {switchLabel}
                </Link>
              </p>
            </div>
          </div>
        </section>

        <aside className="relative hidden h-dvh overflow-hidden bg-[#06201d] lg:block">
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_70%_18%,rgba(229,196,106,0.34),transparent_28%),radial-gradient(circle_at_30%_80%,rgba(46,158,140,0.30),transparent_32%),linear-gradient(135deg,#041311_0%,#0b3a34_52%,#071b18_100%)]" />
          <div
            className="absolute inset-0 opacity-[0.22]"
            style={{
              backgroundImage:
                'linear-gradient(30deg, rgba(255,255,255,.18) 1px, transparent 1px), linear-gradient(150deg, rgba(212,173,74,.26) 1px, transparent 1px)',
              backgroundSize: '72px 72px',
            }}
          />
          <div className="absolute inset-y-0 left-0 w-32 bg-gradient-to-r from-[#f6f8f7] to-transparent" />
          <div className="relative z-10 flex h-full flex-col justify-between p-10 xl:p-12">
            <div className="ml-auto flex w-fit items-center gap-2 rounded-full border border-white/15 bg-white/10 px-4 py-2 text-sm font-medium text-white/82 backdrop-blur">
              <Sparkles size={16} />
              Apprendre avec clarte
            </div>

            <div className="mx-auto w-full max-w-[560px]">
              <div className="relative mx-auto aspect-[4/5] max-h-[68vh] overflow-hidden rounded-[34px] border border-white/15 bg-white/10 shadow-[0_40px_120px_rgba(0,0,0,0.42)] backdrop-blur">
                <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_18%,rgba(255,232,166,0.55),transparent_24%),linear-gradient(180deg,rgba(255,255,255,0.10),rgba(255,255,255,0.02))]" />
                <div className="absolute left-1/2 top-[52%] h-[76%] w-[58%] -translate-x-1/2 -translate-y-1/2 rounded-t-full border border-[#d4ad4a]/55 bg-[#082d28]/65 shadow-[inset_0_0_80px_rgba(212,173,74,0.16),0_0_90px_rgba(212,173,74,0.14)]" />
                <div className="absolute left-1/2 top-[52%] h-[58%] w-[38%] -translate-x-1/2 -translate-y-1/2 rounded-t-full border border-white/18 bg-gradient-to-b from-[#f5d98b]/45 to-transparent" />
                <div className="absolute inset-x-10 bottom-10 rounded-2xl border border-white/15 bg-[#031412]/55 p-5 backdrop-blur">
                  <div className="flex items-center gap-3">
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#d4ad4a]/18 text-[#f0cf75]">
                      <BookOpenCheck size={21} />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-white">Ton espace d'apprentissage</p>
                      <p className="mt-1 text-xs leading-5 text-white/62">Coran, cours, bibliotheque et memorisation dans une interface calme.</p>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <p className="max-w-md text-sm leading-6 text-white/58">
              Une experience pensee pour etudier, retrouver tes notes et reprendre ton parcours sans distraction.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
