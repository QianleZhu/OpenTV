import { SiteNav } from "@/components/site-nav"
import { Hero } from "@/components/landing/hero"
import { InspirationsSection } from "@/components/landing/inspirations-section"
import { ProjectAnatomy } from "@/components/landing/project-anatomy"
import { AgentPlanning } from "@/components/landing/agent-planning"
import { WorkflowShowcase } from "@/components/landing/workflow-showcase"
import { Works } from "@/components/landing/works"
import { CtaFooter } from "@/components/landing/cta-footer"

export default function HomePage() {
  return (
    <main className="relative">
      <SiteNav />
      <Hero />
      <InspirationsSection />
      <ProjectAnatomy />
      <AgentPlanning />
      <WorkflowShowcase />
      <Works />
      <CtaFooter />
    </main>
  )
}
