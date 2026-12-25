import { useRef } from 'react';
import { useReveal } from '../../hooks/useReveal';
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

const EXPERIENCE = [
  { role: 'Full-Stack Developer Intern', org: 'Spotmies', when: 'Dec 2025 – Jun 2026' },
  { role: 'Frontend Development Intern', org: 'Pit Solutions', when: 'Dec 2022 – May 2023' },
];

const SKILLS = ['React', 'TypeScript', 'Node.js', 'Python', 'Java', 'FastAPI', 'Django REST', 'PostgreSQL', 'Docker', 'AWS'];

export function BuilderSection() {
  const ref = useRef<HTMLElement>(null);
  useReveal(ref);

  return (
    <section ref={ref} id="builder" className="relative scroll-mt-24 mx-auto max-w-[1120px] px-[18px] pb-14 sm:px-[clamp(20px,6vw,96px)] sm:pb-20">
      <span className="reveal inline-block text-[13px] font-semibold text-primary">About the builder</span>
      <div className="reveal glass-edge mt-4 overflow-hidden rounded-[32px] bg-card">
        <div className="flex flex-col gap-5 p-6 sm:flex-row sm:items-center sm:gap-7 sm:p-9">
          <img
            src={`${import.meta.env.BASE_URL}builder/raju.jpg`}
            alt="Raju Chowdavada"
            width={480}
            height={480}
            loading="lazy"
            className="h-[120px] w-[120px] flex-none rounded-[28px] object-cover shadow-[0_10px_30px_-12px_rgba(11,31,51,0.45)] ring-1 ring-ink/10 sm:h-[152px] sm:w-[152px]"
          />
          <div className="min-w-0">
            <h2 className="text-[clamp(30px,3.4vw,42px)] leading-[1.05] font-bold tracking-[-0.04em]">
              Raju <em className="font-display font-extrabold not-italic text-primary">Chowdavada</em>
            </h2>
            <p className="mt-1.5 text-[14px] font-semibold text-ink/65">Full-Stack Developer · B.Tech CSE, MVGR College of Engineering, 2026</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <a
                href={GITHUB.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-10 items-center gap-2 rounded-full bg-[#1f2328] pr-4 pl-3 text-[13.5px] font-semibold text-white transition-transform hover:-translate-y-px hover:bg-black"
              >
                <GitHubIcon className="h-[18px] w-[18px]" />
                GitHub <span className="max-sm:hidden font-mono text-[11.5px] font-medium text-white/60">@{GITHUB.handle}</span>
              </a>
              <a
                href={LINKEDIN.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-10 items-center gap-2 rounded-full bg-[#0a66c2] pr-4 pl-3 text-[13.5px] font-semibold text-white transition-transform hover:-translate-y-px hover:bg-[#004182]"
              >
                <LinkedInIcon className="h-4 w-4" />
                LinkedIn
              </a>
              {MORE.map((l) => (
                <a
                  key={l.label}
                  href={l.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="tile inline-flex h-10 items-center rounded-full px-4 text-[13.5px] font-semibold text-ink/80 transition-colors hover:bg-ink/[0.08] hover:text-ink"
                >
                  {l.label}
                </a>
              ))}
            </div>
          </div>
        </div>

        <div className="border-t border-ink/10 p-6 sm:p-9">
          <p className="max-w-[680px] text-[16px] leading-relaxed text-ink/75">
            Full-stack software engineer and AI builder crafting scalable digital products and interactive web
            experiences. Builds REST APIs and full-stack systems with Java, Python, Node.js and React, deploys
            them on AWS and Vercel, and has solved 450+ problems on LeetCode and CodeChef. Built this map of Vizag
            from open data.
          </p>
          <div className="mt-5 flex flex-wrap gap-1.5">
            {SKILLS.map((s) => (
              <span key={s} className="tile rounded-full px-3 py-1 text-[12.5px] font-semibold text-ink/70">
                {s}
              </span>
            ))}
          </div>

          <div className="mt-8 grid gap-8 md:grid-cols-2">
            <div>
              <h3 className="mb-2.5 text-xs font-bold tracking-[0.04em] text-ink/65 uppercase">Experience</h3>
              <ul className="space-y-2.5">
                {EXPERIENCE.map((e) => (
                  <li key={e.org} className="flex items-baseline justify-between gap-3 border-t border-ink/10 pt-2.5">
                    <span>
                      <b className="block text-[14.5px] font-semibold">{e.org}</b>
                      <span className="text-[13px] text-ink/65">{e.role}</span>
                    </span>
                    <span className="flex-none font-mono text-[11.5px] text-ink/65 tabular-nums">{e.when}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="mb-2.5 text-xs font-bold tracking-[0.04em] text-ink/65 uppercase">Selected work</h3>
              <ul className="space-y-2.5">
                {WORK.map((w) => (
                  <li key={w.name} className="border-t border-ink/10 pt-2.5">
                    <a href={w.href} target="_blank" rel="noopener noreferrer" className="group flex items-baseline justify-between gap-3">
                      <span>
                        <b className="block text-[14.5px] font-semibold group-hover:text-primary">{w.name}</b>
                        <span className="text-[13px] text-ink/65">{w.stack}</span>
                      </span>
                      <ArrowIcon className="h-3.5 w-3.5 flex-none -rotate-45 text-ink/65 transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
