import fs from 'fs';
import path from 'path';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';

const outDir = path.resolve('public/assets/sample-docs');
if (!fs.existsSync(outDir)) {
  fs.mkdirSync(outDir, { recursive: true });
}

// 1. Generate Excel (.xlsx) using SheetJS
function generateExcel() {
  const wb = XLSX.utils.book_new();

  // Sheet 1: Summary & Metrics
  const summaryData = [
    ['1CloudHub Enterprise Cloud Migration & FinOps Benchmarks — Q4 2026', '', '', '', ''],
    ['Service Line', 'Current Baseline', 'Target Q4', 'Variance', 'Status'],
    ['Infrastructure TCO Savings', '$480,000 / yr', '$316,000 / yr', '-34.2%', 'Optimized'],
    ['RTO (Recovery Time Objective)', '15 mins', '< 2 mins', '-86.7%', 'Verified'],
    ['Workloads Migrated to AWS/Azure', '18 instances', '64 instances', '+255.6%', 'On Track'],
    ['Security & MAS TRM Compliance', '88 / 100', '98 / 100', '+11.4%', 'Passed Audit'],
    ['Automated Deployment Pipelines', '12 repos', '48 repos', '+300.0%', 'Active'],
  ];
  const ws1 = XLSX.utils.aoa_to_sheet(summaryData);
  XLSX.utils.book_append_sheet(wb, ws1, 'Summary & Metrics');

  // Sheet 2: Rate Card
  const rateData = [
    ['1CloudHub 2026 Multi-Currency Engineering Rate Card', '', '', '', ''],
    ['Role & Seniority Tier', 'Singapore (SGD/day)', 'Malaysia (MYR/day)', 'Indonesia (IDR/day)', 'India (INR/day)'],
    ['Principal Cloud Solutions Architect', '$2,200', 'RM 7,200', 'IDR 25,000,000', '₹110,000'],
    ['Lead Migration & DevOps Engineer', '$1,850', 'RM 6,000', 'IDR 21,000,000', '₹90,000'],
    ['Senior DevSecOps & Security Specialist', '$1,650', 'RM 5,400', 'IDR 19,000,000', '₹82,000'],
    ['AI/ML & Data Engineering Specialist', '$2,000', 'RM 6,500', 'IDR 23,000,000', '₹95,000'],
    ['Cloud Support & Managed Services Lead', '$1,350', 'RM 4,400', 'IDR 15,500,000', '₹68,000'],
  ];
  const ws2 = XLSX.utils.aoa_to_sheet(rateData);
  XLSX.utils.book_append_sheet(wb, ws2, 'Regional Rate Card');

  // Sheet 3: Commercial Matrix & Approvals
  const govData = [
    ['Approval Matrix & Governance Thresholds', '', '', ''],
    ['Deal Discount Range', 'Required Reviewer', 'Approver', 'Turnaround SLA'],
    ['Standard (0% - 10%)', 'Commercial Finance (Sarah Patel)', 'Regional Sales Head', '4 business hours'],
    ['Tier 2 (11% - 20%)', 'Commercial Finance Director', 'Content Approver (Mei Lin Tan)', '24 business hours'],
    ['Strategic Tier (> 20%)', 'Finance & Legal Counsel', 'Executive Committee', '48 business hours'],
  ];
  const ws3 = XLSX.utils.aoa_to_sheet(govData);
  XLSX.utils.book_append_sheet(wb, ws3, 'Approval Matrix');

  const xlsxPath = path.join(outDir, '1CH-Commercial-Quotation-Template-v2.xlsx');
  XLSX.writeFile(wb, xlsxPath);
  console.log('Generated:', xlsxPath);
}

// 2. Generate Word (.docx) using JSZip with standard OOXML
async function generateDocx() {
  const zip = new JSZip();

  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`
  );

  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`
  );

  const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p>
      <w:pPr><w:pStyle w:val="Heading1"/><w:jc w:val="center"/></w:pPr>
      <w:r><w:rPr><w:b/><w:sz w:val="48"/><w:color w:val="2E4057"/></w:rPr><w:t>MUTUAL NON-DISCLOSURE AGREEMENT</w:t></w:r>
    </w:p>
    <w:p>
      <w:pPr><w:jc w:val="center"/></w:pPr>
      <w:r><w:rPr><w:i/><w:color w:val="718096"/></w:rPr><w:t>1CloudHub Pte. Ltd. (Official Template v3 — Governed by Legal)</w:t></w:r>
    </w:p>
    <w:p/>
    <w:p>
      <w:pPr><w:pStyle w:val="Heading2"/></w:pPr>
      <w:r><w:rPr><w:b/><w:sz w:val="32"/><w:color w:val="4A5568"/></w:rPr><w:t>1. Purpose &amp; Scope of Disclosure</w:t></w:r>
    </w:p>
    <w:p>
      <w:r><w:t>This Mutual Non-Disclosure Agreement ("Agreement") is entered into by and between 1CloudHub Pte. Ltd. ("1CloudHub") and the counterparty named in the Schedule hereto ("Company"). The parties wish to explore a potential business engagement concerning enterprise cloud migration, multi-tenant knowledge governance, and secure data pipeline integration ("Authorized Purpose").</w:t></w:r>
    </w:p>
    <w:p/>
    <w:p>
      <w:pPr><w:pStyle w:val="Heading2"/></w:pPr>
      <w:r><w:rPr><w:b/><w:sz w:val="32"/><w:color w:val="4A5568"/></w:rPr><w:t>2. Confidential Information Defined</w:t></w:r>
    </w:p>
    <w:p>
      <w:r><w:t>"Confidential Information" shall include all proprietary technical data, software architecture, migration runbooks, API connectors, commercial rate cards, pricing formulas, and security controls marked confidential or reasonably understood to be confidential.</w:t></w:r>
    </w:p>
    <w:p/>
    <w:p>
      <w:pPr><w:pStyle w:val="Heading2"/></w:pPr>
      <w:r><w:rPr><w:b/><w:sz w:val="32"/><w:color w:val="4A5568"/></w:rPr><w:t>3. Standard 3-Year Term &amp; Mandatory Governance Rule</w:t></w:r>
    </w:p>
    <w:p>
      <w:r><w:t>The obligations of non-disclosure shall continue for a period of three (3) years from the date of initial disclosure. Sales teams must use this published template without alteration; any proposed redlines require formal sign-off by General Counsel (Priya Nair) and Content Approver (Mei Lin Tan).</w:t></w:r>
    </w:p>
    <w:p/>
    <w:tbl>
      <w:tr>
        <w:tc><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>1CloudHub Pte. Ltd.</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Receiving Party / Counterparty</w:t></w:r></w:p></w:tc>
      </w:tr>
      <w:tr>
        <w:tc><w:p><w:r><w:t>Signature: ______________________</w:t></w:r></w:p><w:p><w:r><w:t>Name: Priya Nair (General Counsel)</w:t></w:r></w:p><w:p><w:r><w:t>Date: __________________________</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>Signature: ______________________</w:t></w:r></w:p><w:p><w:r><w:t>Name: __________________________</w:t></w:r></w:p><w:p><w:r><w:t>Date: __________________________</w:t></w:r></w:p></w:tc>
      </w:tr>
    </w:tbl>
  </w:body>
</w:document>`;

  zip.file('word/document.xml', docXml);

  const buffer = await zip.generateAsync({ type: 'nodebuffer' });
  const docxPath = path.join(outDir, '1CH-Standard-Mutual-NDA-2026-v3.docx');
  fs.writeFileSync(docxPath, buffer);
  console.log('Generated:', docxPath);
}

// 3. Generate PDF (.pdf) - fully valid PDF 1.4 document
function generatePdf() {
  const content = `%PDF-1.4
1 0 obj
<<
  /Type /Catalog
  /Pages 2 0 R
>>
endobj
2 0 obj
<<
  /Type /Pages
  /Kids [3 0 R 4 0 R]
  /Count 2
>>
endobj
3 0 obj
<<
  /Type /Page
  /Parent 2 0 R
  /MediaBox [0 0 612 792]
  /Contents 5 0 R
  /Resources <<
    /Font <<
      /F1 7 0 R
      /F2 8 0 R
    >>
  >>
>>
endobj
4 0 obj
<<
  /Type /Page
  /Parent 2 0 R
  /MediaBox [0 0 612 792]
  /Contents 6 0 R
  /Resources <<
    /Font <<
      /F1 7 0 R
      /F2 8 0 R
    >>
  >>
>>
endobj
5 0 obj
<< /Length 520 >>
stream
BT
/F1 20 Tf
50 720 Td
(CASE STUDY: TIER-1 ASEAN BANK CORE CLOUD MIGRATION) Tj
/F2 10 Tf
0 -24 Td
(1CloudHub Enterprise Delivery Practice | Singapore HQ) Tj
/F1 13 Tf
0 -36 Td
(1. Executive Summary & Client Background) Tj
/F2 11 Tf
0 -20 Td
(A premier Singapore-headquartered financial institution with operations across 4 ASEAN) Tj
0 -16 Td
(countries selected 1CloudHub to migrate 48 core banking and wealth management workloads) Tj
0 -16 Td
(to a high-availability AWS multi-region landing zone compliant with MAS TRM guidelines.) Tj
/F1 13 Tf
0 -32 Td
(2. Verified Delivery Outcomes & Production Benchmarks) Tj
/F2 11 Tf
0 -20 Td
(- 48 complex microservices cut over across 16 weeks with ZERO rollbacks.) Tj
0 -16 Td
(- 99.995% production uptime achieved throughout national holiday cutover weekends.) Tj
0 -16 Td
(- 34.2% annual run-rate cloud infrastructure reduction validated by finance audits.) Tj
0 -16 Td
(- Recovery Time Objective (RTO) reduced from 4 hours to under 2 minutes.) Tj
ET
endstream
endobj
6 0 obj
<< /Length 480 >>
stream
BT
/F1 16 Tf
50 720 Td
(CASE STUDY: CONTINUED - ARCHITECTURE & GOVERNANCE) Tj
/F1 13 Tf
0 -36 Td
(3. Regulatory Compliance & Landing Zone Controls) Tj
/F2 11 Tf
0 -20 Td
(The deployment incorporated automated guardrails for data residency, end-to-end) Tj
0 -16 Td
(AES-256 envelope encryption, and immutable audit logging conforming to MAS TRM,) Tj
0 -16 Td
(BNM RMiT, and international ISO/IEC 27001 standards.) Tj
/F1 13 Tf
0 -32 Td
(4. Fact-Check Sign-off) Tj
/F2 11 Tf
0 -20 Td
(Verified by: Marcus Chen, Head of Cloud Delivery & Architecture) Tj
0 -16 Td
(Approved by: Mei Lin Tan, VP Content Governance & Strategy) Tj
0 -16 Td
(Review Status: Published & Verified | Cadence: Mandatory Quarterly) Tj
ET
endstream
endobj
7 0 obj
<<
  /Type /Font
  /Subtype /Type1
  /BaseFont /Helvetica-Bold
>>
endobj
8 0 obj
<<
  /Type /Font
  /Subtype /Type1
  /BaseFont /Helvetica
>>
endobj
xref
0 9
0000000000 65535 f 
0000000009 00000 n 
0000000058 00000 n 
0000000123 00000 n 
0000000282 00000 n 
0000000441 00000 n 
0000001015 00000 n 
0000001549 00000 n 
0000001625 00000 n 
trailer
<<
  /Size 9
  /Root 1 0 R
>>
startxref
1696
%%EOF
`;

  const pdfPath = path.join(outDir, '1CH-CS-ASEAN-Bank-Migration-v2.pdf');
  fs.writeFileSync(pdfPath, content.trim() + '\n');
  console.log('Generated:', pdfPath);
}

// 4. Generate PPTX (.pptx) - valid PowerPoint zip with multiple slides
async function buildPptxZip(slidesData, fileName) {
  const zip = new JSZip();
  let contentTypesOverrides = '';
  let presRels = '';
  let sldIdLst = '';

  slidesData.forEach((s, i) => {
    const sNum = i + 1;
    const rId = `rId${sNum}`;
    contentTypesOverrides += `  <Override PartName="/ppt/slides/slide${sNum}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>\n`;
    presRels += `  <Relationship Id="${rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${sNum}.xml"/>\n`;
    sldIdLst += `    <p:sldId id="${256 + i}" r:id="${rId}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/>\n`;

    let bulletXml = '';
    s.bullets.forEach((b) => {
      bulletXml += `          <a:p><a:r><a:t>${b.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</a:t></a:r></a:p>\n`;
    });

    const slideXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
  <p:cSld>
    <p:spTree>
      <p:sp>
        <p:nvSpPr>
          <p:cNvPr id="2" name="Title 1"/>
          <p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr>
          <p:nvPr><p:ph type="title"/></p:nvPr>
        </p:nvSpPr>
        <p:txBody>
          <a:p><a:r><a:t>${s.title.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</a:t></a:r></a:p>
        </p:txBody>
      </p:sp>
      <p:sp>
        <p:nvSpPr>
          <p:cNvPr id="3" name="Subtitle 2"/>
          <p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr>
          <p:nvPr><p:ph type="subTitle"/></p:nvPr>
        </p:nvSpPr>
        <p:txBody>
          <a:p><a:r><a:t>${s.sub.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</a:t></a:r></a:p>
        </p:txBody>
      </p:sp>
      <p:sp>
        <p:nvSpPr>
          <p:cNvPr id="4" name="Content 3"/>
          <p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr>
          <p:nvPr><p:ph type="body"/></p:nvPr>
        </p:nvSpPr>
        <p:txBody>
${bulletXml}        </p:txBody>
      </p:sp>
    </p:spTree>
  </p:cSld>
</p:sld>`;

    zip.file(`ppt/slides/slide${sNum}.xml`, slideXml);
  });

  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
${contentTypesOverrides}</Types>`
  );

  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
</Relationships>`
  );

  zip.file(
    'ppt/presentation.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:sldIdLst>
${sldIdLst}  </p:sldIdLst>
</p:presentation>`
  );

  zip.file(
    'ppt/_rels/presentation.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${presRels}</Relationships>`
  );

  const buffer = await zip.generateAsync({ type: 'nodebuffer' });
  const targetPath = path.join(outDir, fileName);
  fs.writeFileSync(targetPath, buffer);
  console.log('Generated presentation:', targetPath);
}

async function generatePptxFiles() {
  const masterCompanySlides = [
    {
      title: '1CloudHub Master Company Pitch Deck (Official v4)',
      sub: 'Accelerating Enterprise Cloud & AI Adoption across ASEAN & India',
      bullets: [
        'One source of truth enterprise knowledge & governance platform',
        'Headquartered in Singapore with engineering delivery hubs in KL, Jakarta, and Chennai',
        'Premier AWS & Microsoft Azure Migration and FinOps consulting partner',
      ],
    },
    {
      title: 'Enterprise Cloud Migration & FinOps Architecture',
      sub: 'Automated Discovery, Landing Zones, and Continuous Cost Optimization',
      bullets: [
        'Multi-region AWS & Azure Landing Zones with built-in MAS TRM compliance guardrails',
        'Automated live cutover framework with sub-second health probes and instant rollback protection',
        'Continuous FinOps telemetry delivering verified 34.2% average infrastructure TCO reduction',
        'Automated IaC deployments via Terraform, OpenTofu, and GitOps pipelines',
      ],
    },
    {
      title: 'RISE with SAP on AWS & Azure Practice',
      sub: 'Enterprise ERP Modernization with Zero Business Disruption',
      bullets: [
        'Automated S/4HANA brownfield and greenfield migrations on AWS EC2 High-Memory instances',
        'High-availability Pacemaker clustering across Availability Zones with automated failover',
        'Clean Core architecture preserving standard SAP release updates and BTP integrations',
        'Deep SAP certified competencies in Basis, ABAP on Cloud, and HANA replication',
      ],
    },
    {
      title: 'Verified Delivery Outcomes & Production Benchmarks',
      sub: 'Tier-1 Banking & Telecommunications Production Migration Results',
      bullets: [
        '48 Core Banking & Wealth Management workloads migrated with ZERO rollbacks',
        '99.995% production uptime achieved throughout national holiday cutover weekends',
        'Recovery Time Objective (RTO) reduced from 4 hours to under 2 minutes',
        'MAS TRM, BNM RMiT, and ISO 27001 audit clearance achieved on initial submission',
      ],
    },
    {
      title: 'Commercial Governance & SLA Guarantees',
      sub: 'Quarterly Accountability Cycles and Transparent Pricing Models',
      bullets: [
        'Mandatory 90-day review cycles ensure all collateral and architecture remains authoritative',
        'Role-based access and dual-approver sign-off on all customer-facing rate cards',
        'Tiered discount matrix with 4-hour SLA on standard commercial turnarounds',
        'Dedicated ASEAN account team and 24/7 follow-the-sun enterprise support',
      ],
    },
  ];

  const sapOnAwsSlides = [
    {
      title: 'RISE with SAP on AWS: Enterprise Pitch Deck (v2.0)',
      sub: '1CloudHub Enterprise Practice · Modernizing SAP S/4HANA on AWS with Zero Disruption',
      bullets: [
        '1CloudHub Premier AWS Consulting & Migration Competency Partner across ASEAN',
        'Automated S/4HANA landing zones compliant with MAS TRM and BNM guidelines',
        'Proven cutover methodology: 48+ mission-critical workloads migrated with zero rollbacks',
        'Clean-Core architecture preserving standard SAP release updates and BTP side-by-side extensibility',
      ],
    },
    {
      title: 'Executive Summary & Strategic Transformation Goals',
      sub: 'Accelerating Business Agility, Eliminating Technical Debt & Reducing TCO',
      bullets: [
        'Migrate legacy SAP ECC 6.0 databases onto high-performance SAP HANA on AWS Cloud',
        'Achieve guaranteed 99.995% availability across dual Availability Zones',
        'Verified 34.2% average infrastructure TCO reduction validated by independent finance audits',
        'Automate regulatory compliance reporting for financial and enterprise audits',
      ],
    },
    {
      title: 'AWS Multi-AZ Reference Architecture for SAP Workloads',
      sub: 'High-Availability Production Landing Zone with Dedicated VPC Isolation',
      bullets: [
        'Amazon EC2 High-Memory instances (u-6tb1.metal, r6i.32xlarge) for SAP HANA DB',
        'High-availability Pacemaker clustering with sub-30 second automated failover',
        'AWS Network Firewall, Transit Gateway, and Route 53 private DNS resolution',
        'Automated SAP backint streaming encrypted backups directly to Amazon S3 with Glacier Vault Lock',
      ],
    },
    {
      title: 'Migration Methodology & Structured Cutover Framework',
      sub: '4-Phase Zero-Disruption Migration Roadmap',
      bullets: [
        'Phase 1 — Discovery & Assessment: SAP Readiness Check & DMO database sizing',
        'Phase 2 — Mobilize & Sandbox: Multi-AZ Landing Zone deployment via Terraform and OpenTofu',
        'Phase 3 — Dress Rehearsal: Full mock cutover and UAT sign-off in 48-hour window',
        'Phase 4 — Production Cutover: Go-live execution with 24/7 hypercare support and sub-second health probes',
      ],
    },
    {
      title: 'Clean Core Strategy & SAP BTP Integration',
      sub: 'Preserving Standard SAP Release Cycles While Extending Custom Functionality',
      bullets: [
        'Side-by-side extensibility using SAP Business Technology Platform (BTP) on AWS',
        'Decoupled REST & GraphQL API connectors for Salesforce, Workday, ServiceNow, and Big Data Lakehouse',
        'Automated custom ABAP code remediation toolchain for clean S/4HANA compatibility',
        'Event-driven integration using Amazon EventBridge and SAP Event Mesh',
      ],
    },
    {
      title: 'Enterprise FinOps & Continuous Cost Optimization',
      sub: 'FinOps Telemetry Delivering Measurable Cost Efficiency',
      bullets: [
        'Automated non-production environment start/stop scheduling saving 42% on dev/test tiers',
        'Multi-year Compute Savings Plans and Reserved Instances for production SAP HANA',
        'Real-time cost allocation tags by cost center, business unit, and SAP system ID (SID)',
        'Continuous right-sizing recommendations powered by AWS Compute Optimizer',
      ],
    },
    {
      title: 'Verified Production Benchmarks & Tier-1 Case Study',
      sub: 'Proven Outcomes from Tier-1 ASEAN Banking & Telecommunications Deployments',
      bullets: [
        'Batch processing runtime reduced by 72% (from 6.5 hours to 1.8 hours)',
        'Disaster Recovery RTO reduced from 12 hours to under 15 minutes',
        '99.995% production uptime achieved throughout national holiday cutover weekends',
        'MAS TRM and BNM RMiT regulatory audit clearance achieved on initial submission',
      ],
    },
    {
      title: 'Commercial Governance, SLA Guarantees & AWS MAP Funding',
      sub: 'Transparent Milestones, SLA Guarantees, and AWS Co-Funding Programs',
      bullets: [
        'Complimentary 2-Week SAP on AWS Readiness & Sizing Assessment by Certified Solutions Architects',
        'AWS Migration Acceleration Program (MAP) co-funding up to $250,000 for qualifying workloads',
        'Mandatory 90-day governance review cycles ensuring all architecture and runbooks remain authoritative',
        'Dedicated ASEAN technical account team and 24/7 follow-the-sun enterprise support',
      ],
    },
  ];

  await buildPptxZip(masterCompanySlides, '1CH-Master-Company-Pitch-Deck-v4.pptx');
  await buildPptxZip(sapOnAwsSlides, '1CloudHub_UM_RISE_with_SAP_on_AWS_Pitchv2.0.pptx');
}

async function run() {
  generateExcel();
  await generateDocx();
  generatePdf();
  await generatePptxFiles();
  console.log('Sample documents generation complete!');
}

run();

