import Navbar from '@/components/landing/Navbar';
import HeroSection from '@/components/landing/HeroSection';
import RiskPhilosophy from '@/components/landing/RiskPhilosophy';
import ScopeSection from '@/components/landing/ScopeSection';
import AppointmentCTA from '@/components/landing/AppointmentCTA';
import Footer from '@/components/landing/Footer';

export default function LandingPage() {
  return (
    <main className="min-h-screen bg-brand-background">
      <Navbar />
      <HeroSection />
      <RiskPhilosophy />
      <ScopeSection />
      <AppointmentCTA />
      <Footer />
    </main>
  );
}