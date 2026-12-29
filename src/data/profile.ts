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
  email: 'lucas@vidm.ar',
  siteUrl: 'https://vidm.ar',
  description:
    'Electronics engineer and economist, VP of Innovation at AgileEngine, teacher and AI Board member at UADE.',
  bioIntro:
    'Hey, I’m Lucas, I’m an electronics engineer and economist, currently exploring master’s programs. I’ve been in tech my whole life, and like most people my age got into it because of video games. Started out when I was 12 repairing computers at a local shop, which introduced me to the world of electronics. Ever since then, I’ve been involved with tech one way or another.',
  bioBackground:
    'Now, I’m VP of Innovation at AgileEngine, at UADE, I teach various system design, electronics and science classes and also participate as a member of the AI Board. In my free time, I also collaborate on research projects for the university, and these days I’m mostly experimenting with anything AI related.',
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
      text: 'Appointed Director of Innovation, then VP of Innovation at AgileEngine, overseeing a $12M portfolio and launching Catalyst. Graduated with a BSc in Economics at UADE, joined UADE as a professor, and co-founded the Silicon Valley CTO Club.',
    },
  ] as TimelineItem[],
};
