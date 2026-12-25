import { useRef } from 'react';
import { useReveal } from '../../hooks/useReveal';
import { Sparkles, useSpotlight } from '../ui/Sparkles';
import { ArrowIcon, GitHubIcon, LinkedInIcon } from '../ui/icons';

/**
 * About the builder. Everything here comes from the builder's own résumé and portfolio (raju-codes.me,
 * read 2026-12-15); the photo is cropped from the portfolio's cover image. Phone and e-mail are left out.
 */
const GITHUB = { handle: '23335a0504raju', href: 'https://github.com/23335a0504raju' };
const LINKEDIN = { href: 'https://www.linkedin.com/in/raju-chowdavada-06b734347' };
const MORE = [
  { label: 'Portfolio', href: 'https://raju-codes.me/' },
  { label: 'Résumé', href: 'https://drive.google.com/file/d/1pbu_Uka126tk0wywoqm3I6EqwHZ3hThT/view?usp=drive_link' },
  { label: 'LeetCode', href: 'https://leetcode.com/u/Raju_Ch8464/' },
];

const WORK = [
  { name: 'SmartWay Traffic', stack: 'FastAPI · YOLOv8 · SUMO', href: 'https://smartway-traffic.vercel.app/' },
  { name: 'Campus Colab', stack: 'React · Django REST', href: 'https://campus-colab.vercel.app/' },
  { name: 'Smart Stock', stack: 'React · Django REST · ML forecasting', href: 'https://inventory-pi-smoky.vercel.app/' },
];

const SKILLS = ['React', 'TypeScript', 'Node.js', 'Python', 'Java', 'FastAPI', 'Django REST', 'PostgreSQL', 'Docker', 'AWS'];

const EXPERIENCE = [
  { role: 'Full-Stack Developer Intern', org: 'Spotmies', when: 'Dec 2025 – Jun 2026' },
  { role: 'Frontend Development Intern', org: 'Pit Solutions', when: 'Dec 2022 – May 2023' },
];


export function BuilderSection() {
  const ref = useRef<HTMLElement>(null);
  const card = useRef<HTMLDivElement>(null);
  useReveal(ref);
  useSpotlight(card);

  const pill =
    'inline-flex h-9 items-center gap-1.5 rounded-full border border-ink/10 bg-paper px-3.5 text-[13px] font-semibold text-ink/80 transition-all duration-300 hover:-translate-y-0.5 hover:border-primary/40 hover:text-primary';

  return (
    <section ref={ref} id="builder" className="relative isolate scroll-mt-24 mx-auto max-w-[1320px] px-[18px] pb-16 sm:px-[clamp(20px,6vw,96px)] sm:pb-20">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 -top-6 bottom-0 -z-10 overflow-hidden [mask-image:radial-gradient(ellipse_at_center,black_35%,transparent_72%)]">
        <span className="aurora top-[0%] left-[-4%] h-[220px] w-[360px] bg-[#7fd3ff] opacity-40" />
        <span className="aurora right-[-4%] bottom-[0%] h-[200px] w-[340px] bg-[#ffc6a8] opacity-40 [animation-delay:-7s]" />
        <Sparkles count={12} seed={11} size={11} />
      </div>

      <span className="reveal inline-block text-[13px] font-semibold text-primary">About the builder</span>
      <div ref={card} className="reveal glow-border spotlight mt-3 overflow-hidden rounded-[26px] shadow-[0_24px_60px_-36px_rgba(16,42,72,0.45)]">
        <div className="flex flex-col gap-5 px-5 py-5 sm:px-8 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-4">
            <div className="relative flex-none">
              <span aria-hidden className="glow-ring absolute -inset-[3px] rounded-[22px] opacity-80" />
              <img
                src={`${import.meta.env.BASE_URL}builder/raju.jpg`}
                alt="Raju Chowdavada"
                width={480}
                height={480}
                loading="lazy"
                className="relative h-[72px] w-[72px] rounded-[20px] border-[3px] border-card object-cover"
              />
            </div>
            <div className="min-w-0">
              <h2 className="text-[26px] leading-tight font-bold tracking-[-0.04em]">
                Raju <span className="shine-text font-display font-extrabold">Chowdavada</span>
              </h2>
              <p className="text-[13px] text-ink/60">Full-Stack Developer · B.Tech CSE, MVGR College of Engineering, 2026</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <a href={GITHUB.href} target="_blank" rel="noopener noreferrer" className="group/btn relative inline-flex h-9 items-center gap-2 overflow-hidden rounded-full bg-[#1f2328] px-3.5 text-[13px] font-semibold text-white transition-transform duration-300 hover:-translate-y-0.5">
              <Shine />
              <GitHubIcon className="h-4 w-4" /> GitHub
            </a>
            <a href={LINKEDIN.href} target="_blank" rel="noopener noreferrer" className="group/btn relative inline-flex h-9 items-center gap-2 overflow-hidden rounded-full bg-[#0a66c2] px-3.5 text-[13px] font-semibold text-white transition-transform duration-300 hover:-translate-y-0.5">
              <Shine />
              <LinkedInIcon className="h-3.5 w-3.5" /> LinkedIn
            </a>
            {MORE.map((l) => (
              <a key={l.label} href={l.href} target="_blank" rel="noopener noreferrer" className={pill}>
                {l.label}
                <ArrowIcon className="h-3 w-3 -rotate-45 opacity-60" />
              </a>
            ))}
          </div>
        </div>

        <div className="grid gap-x-10 gap-y-7 border-t border-ink/10 bg-paper/60 px-5 py-6 sm:px-8 lg:grid-cols-[1.35fr_1fr_1fr]">
          <div>
            <p className="text-[14px] leading-relaxed text-ink/75">
              Full-stack software engineer and AI builder crafting scalable digital products and interactive web
              experiences. Builds REST APIs and full-stack systems with Java, Python, Node.js and React, deploys
              them on AWS and Vercel, and has solved 450+ problems on LeetCode and CodeChef. Built this map of Vizag
              from open data.
            </p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {SKILLS.map((sk) => (
                <span key={sk} className="rounded-full border border-ink/10 bg-card px-2.5 py-0.5 text-[12px] font-semibold text-ink/70 transition-colors hover:border-primary/40 hover:text-primary">
                  {sk}
                </span>
              ))}
            </div>
          </div>
          <div>
            <h3 className="mb-2 font-mono text-[10.5px] tracking-[0.12em] text-ink/45 uppercase">Experience</h3>
            <ul className="space-y-2">
              {EXPERIENCE.map((e) => (
                <li key={e.org} className="border-t border-ink/10 pt-2">
                  <span className="flex items-baseline justify-between gap-3">
                    <b className="text-[14px] font-semibold">{e.org}</b>
                    <span className="flex-none font-mono text-[11px] text-ink/55 tabular-nums">{e.when}</span>
                  </span>
                  <span className="text-[12.5px] text-ink/65">{e.role}</span>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="mb-2 font-mono text-[10.5px] tracking-[0.12em] text-ink/45 uppercase">Selected work</h3>
            <ul className="space-y-2">
              {WORK.map((w) => (
                <li key={w.name} className="border-t border-ink/10 pt-2">
                  <a href={w.href} target="_blank" rel="noopener noreferrer" className="group flex items-baseline justify-between gap-3">
                    <span>
                      <b className="block text-[14px] font-semibold group-hover:text-primary">{w.name}</b>
                      <span className="text-[12.5px] text-ink/65">{w.stack}</span>
                    </span>
                    <ArrowIcon className="h-3.5 w-3.5 flex-none -rotate-45 text-ink/55 transition-transform group-hover:rotate-0 group-hover:text-primary" />
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}

/** A glint that crosses a button on hover. */
function Shine() {
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute inset-y-0 -left-1/2 w-1/3 -skew-x-12 bg-gradient-to-r from-transparent via-white/35 to-transparent transition-transform duration-700 ease-out group-hover/btn:translate-x-[420%]"
    />
  );
}
