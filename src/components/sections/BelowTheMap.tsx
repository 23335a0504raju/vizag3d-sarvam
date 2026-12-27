import { AboutSection } from './AboutSection';
import { AttractionsSection } from './AttractionsSection';
import { BuilderSection } from './BuilderSection';
import { SiteFooter } from '../ui/SiteFooter';

/** Everything under the map, in one lazy chunk (with the animation library only it uses): see App.tsx. */
export default function BelowTheMap() {
  return (
    <>
      <AboutSection />
      <AttractionsSection />
      <BuilderSection />
      <SiteFooter />
    </>
  );
}
