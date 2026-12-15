import { parseCvText } from '../src/cvParse.js';

const sample = `
Johnathan Example
john.example@email.com | +971 50 601 9664 | Dubai, UAE
linkedin.com/in/johnexample

PROFESSIONAL SUMMARY
Results-driven civil engineer with 8 years of experience delivering infrastructure projects across the GCC.

SKILLS
AutoCAD, Revit, Primavera P6, MS Project, Site supervision, Quantity surveying

PROFESSIONAL EXPERIENCE
Senior Site Engineer | Al Naboodah Construction | 2019 - Present
- Led a team of 25 on highway expansion packages
- Coordinated consultants and client inspections

Site Engineer | Arabtec | 2015 - 2019
Managed daily site progress and HSE compliance for residential towers.

EDUCATION
B.Sc. Civil Engineering | American University of Sharjah | 2011 - 2015
High School Diploma | Dubai National School | 2011

CERTIFICATIONS
PMP, NEBOSH IGC

LANGUAGES
English, Arabic, Hindi

PROJECTS
Marina Extension Study | 2018
Feasibility and BOQ review for marina quay wall upgrade.
`;

const glued = `Jane Candidate jane@mail.com +971501112223 Professional Summary Skilled accountant with 5 years experience. Work Experience Accountant | Crescent Trading | 2020 - Present Prepared monthly management accounts. Junior Accountant | Local Co | 2018 - 2020 Education Bachelor of Commerce | University of Dubai | 2014 - 2018 Skills Excel, QuickBooks, VAT, IFRS`;

function show(label, result) {
  const p = result.profile;
  console.log(`\n=== ${label} ===`);
  console.log('sections:', result.meta.sectionsFound);
  console.log('summary:', p.summary.slice(0, 100));
  console.log('skills:', p.skills);
  console.log('experience count:', p.experience.length);
  console.log(p.experienceText);
  console.log('education count:', p.education.length);
  console.log(p.educationText);
  console.log('years:', p.yearsExperience, 'location:', p.location);
  console.log('warning:', result.meta.warning || '(none)');
}

show('structured', parseCvText(sample));
show('glued pdf-like', parseCvText(glued));
