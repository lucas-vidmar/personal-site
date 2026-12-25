export interface TimelineItem {
  year: string;
  text: string;
  placeholder?: boolean;
}

export interface SocialLink {
  label: string;
  href: string;
  external?: boolean;
  placeholder?: boolean;
}

export const profile = {
  name: 'Lucas Vidmar',
  pageTitle: 'Lucas Vidmar · Director of Innovation',
  email: 'lucas@vidm.ar',
  siteUrl: 'https://vidm.ar',
  description:
    'Director of Innovation and technical product leader with a background in Electronics Engineering and Economics.',
  bioIntro:
    'I’m a Director of Innovation and technical product leader with a background in Electronics Engineering and Economics. At AgileEngine, I turn AI capability into client roadmaps, agentic-engineering offers like Catalyst, and internal automation.',
  bioBackground:
    'I hold a BSc in Electronics Engineering and a BSc in Economics from UADE in Buenos Aires, and previously worked on cloud architecture, telecom infrastructure, and automation at Nubity, Huawei, and ExxonMobil.',
  personalInterestsPlaceholder: '',
  languages: ['Spanish (Native)', 'English (Bilingual)'],
  education: [
    {
      year: '2026',
      degree: 'BSc Economics',
      institution: 'UADE',
      notes: 'Minor in Tech Management. Focus on Macroeconomics and Business Strategy.',
    },
    {
      year: '2024',
      degree: 'BSc Electronics Engineering',
      institution: 'UADE',
      notes: 'Graduated with a 10/10 mark. Focus on Telecommunications and Systems Design.',
    },
  ],
  certifications: [
    'AWS Certified Solutions Architect',
    'AWS AI Practitioner',
    'McKinsey Forward Program',
    'Regional Winner, Latin American Innovation Rally (x2)',
    '1st Honorable Mention, Level II Mathematics Olympiad',
  ],
  socials: [
    {
      label: 'LinkedIn',
      href: 'https://www.linkedin.com/in/lucasvidmar/',
      external: true,
    },
    {
      label: 'X',
      href: 'https://x.com/lucasvidmar',
      external: true,
    },
    {
      label: 'GitHub',
      href: 'https://github.com/lucas-vidmar',
      external: true,
    },
  ] as SocialLink[],
  timeline: [
    {
      year: '2022',
      text: 'Started as Automation Engineer at ExxonMobil, building RPA, CI/CD pipelines, and API integrations.',
    },
    {
      year: '2023',
      text: 'Joined Huawei as IP Network Engineer and Technical Product Manager for fixed network infrastructure across Argentina’s major telecoms.',
    },
    {
      year: '2024',
      text: 'Graduated with a BSc in Electronics Engineering (10/10) at UADE and led AWS cloud migrations as Cloud Solutions Architect at Nubity.',
    },
    {
      year: '2025',
      text: 'Director of Technical Strategy & Partnerships at AgileEngine, advising C-level stakeholders on AI adoption and scaling a team of 12.',
    },
    {
      year: '2026',
      text: 'Appointed Director of Innovation at AgileEngine, overseeing a $12M portfolio and launching Catalyst. Graduated with a BSc in Economics at UADE.',
    },
  ] as TimelineItem[],
};
