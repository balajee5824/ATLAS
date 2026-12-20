import os
import zipfile
import shutil

source_pptx = './public/assets/sample-docs/1CH-Master-Company-Pitch-Deck-v4.pptx'
dest_pptx = './public/assets/sample-docs/Gen-AI-Led-Transformation-on-AWS.pptx'
temp_dir = '/tmp/pptx_24_builder'

if os.path.exists(temp_dir):
    shutil.rmtree(temp_dir)

with zipfile.ZipFile(source_pptx, 'r') as zf:
    zf.extractall(temp_dir)

slide_titles = [
    ("Gen AI-led Transformation on AWS", "Enterprise Executive Strategy Deck · 1CloudHub 2026", [
        "Architecting governed enterprise intelligence across cloud, multi-modal LLMs, and high-throughput data lakes.",
        "Delivered by 1CloudHub Cloud Solutions & AI Center of Excellence."
    ]),
    ("Executive Summary & Strategic Vision", "Accelerating Time-to-Value with Governed GenAI on AWS", [
        "Unifying customer data platforms with enterprise-grade Amazon Bedrock and SageMaker JumpStart.",
        "Enforcing strict zero-trust data boundaries, VPC peering, and KMS CMK encryption across all inference endpoints.",
        "Demonstrated 48% acceleration in enterprise content search and policy verification cycles."
    ]),
    ("Market Drivers & AI Evolution in APAC", "From Experimental Pilots to Mission-Critical Production", [
        "Rapid enterprise transition from isolated proof-of-concept sandboxes to enterprise-wide governed architectures.",
        "Regional data residency compliance across Singapore, Philippines, Indonesia, and Malaysia.",
        "FinOps predictability with provisioned throughput units (PTU) and intelligent tiering."
    ]),
    ("1CloudHub Foundation & AWS Competencies", "Premier Cloud Delivery & GenAI Solutions Partner", [
        "AWS Advanced Tier Services Partner with specialized competencies in Migration, DevOps, and Machine Learning.",
        "Over 350+ certified cloud architects and data engineers spanning Singapore, Manila, Jakarta, and Kuala Lumpur.",
        "Proprietary accelerator frameworks delivering production readiness in under 6 weeks."
    ]),
    ("Core Pillar 1: Governed Data Lakes on AWS", "Building the High-Fidelity Knowledge Substrate", [
        "Amazon S3 Intelligent-Tiering with Apache Iceberg and AWS Lake Formation fine-grained column & row permissions.",
        "Automated semantic metadata tagging and PII redaction using AWS Glue and Amazon Macie.",
        "Zero-ETL real-time CDC ingestion pipeline from operational databases to central analytics lakehouse."
    ]),
    ("Core Pillar 2: Foundation Model Orchestration", "Leveraging Amazon Bedrock Multi-Model Selection", [
        "Intelligent routing between Claude 3.5 Sonnet, Titan Embeddings, and Llama 3 based on latency and cost targets.",
        "Private VPC endpoints preventing inference traffic from ever crossing public Internet backbones.",
        "Centralized model parameter tuning, guardrails, and toxic output filtering."
    ]),
    ("Core Pillar 3: Enterprise RAG Architecture", "Retrieval-Augmented Generation at Scale", [
        "Vector search engine utilizing OpenSearch Serverless with HNSW indexing and cosine similarity metric.",
        "Hybrid search scoring combining dense semantic vectors with BM25 lexical token matching.",
        "Contextual chunk re-ranking delivering 94.8% top-3 citation accuracy across internal runbooks."
    ]),
    ("Enterprise Security & Guardrails", "Zero-Trust Architecture for AI Inference", [
        "IAM Roles Anywhere and OAuth2 Bearer token federation ensuring identity-aware inference context.",
        "Automated input prompt sanitization guarding against indirect prompt injection and prompt extraction.",
        "Comprehensive AWS CloudTrail audit logs with tamper-evident S3 Object Lock storage."
    ]),
    ("Mas TRM & ASEAN Regulatory Compliance", "Regional Banking and Insurance Certification", [
        "Compliance alignment with Monetary Authority of Singapore (MAS) Technology Risk Management guidelines.",
        "Full support for Philippines NPC Data Privacy Act (DPA 10173) and Indonesian UU PDP.",
        "Regular automated compliance audit reports with cryptographic document verification."
    ]),
    ("High-Performance Ingestion Engine", "Processing Multi-Format Unstructured Collateral", [
        "Distributed parser extracting clean hierarchical text and tables from PPTX, DOCX, XLSX, and scanned PDFs.",
        "AWS Step Functions orchestrating asynchronous document parsing, embedding generation, and DB indexing.",
        "Sub-second incremental sync pipelines integrated into Jira, Confluence, Slack, and Google Drive."
    ]),
    ("Multi-Agent Architecture & Autonomous Workflows", "Collaborative Specialized Agents", [
        "Planner, Retriever, Synthesizer, and Auditor agent swarm executing complex multi-step research requests.",
        "Deterministic agent handoffs with stateful memory caches and checkpointing.",
        "Human-in-the-loop escalation workflows for high-stakes governance approvals and release triggers."
    ]),
    ("FinOps & Cost Optimization Matrix", "Maximizing ROI and Eliminating Over-Provisioning", [
        "Dynamic token budget allocation with semantic caching saving up to 42% on repetitive enterprise queries.",
        "Provisioned throughput reservations during business peak hours combined with on-demand scale-to-zero at night.",
        "Granular cost attribution by business department, team project, and application service."
    ]),
    ("Production Migration Factory: Step 1-3", "Discovery, Assessment & Target Architecture", [
        "Step 1: Automated portfolio scanning identifying knowledge silos and redundant content versions.",
        "Step 2: Security and compliance risk scoring mapping confidential vs. internal distribution levels.",
        "Step 3: Terraform infrastructure-as-code landing zone deployment across primary and secondary regions."
    ]),
    ("Production Migration Factory: Step 4-6", "Data Sync, Agent Tuning & User Rollout", [
        "Step 4: Initial bulk repository sync with zero business disruption and live dual-write verification.",
        "Step 5: Agent prompt evaluation against standardized company evaluation datasets.",
        "Step 6: Phased country-by-country rollout starting in Singapore, expanding to Manila and Jakarta."
    ]),
    ("Customer Case Study 1: Regulated Banking", "Global Tier-1 Commercial Bank APAC", [
        "Challenge: Siloed regulatory policies across 4 regional branches causing audit delays.",
        "Solution: 1CloudHub GenAI RAG accelerator on AWS with Lake Formation access control.",
        "Impact: 65% faster audit preparation time and 100% compliance audit pass rate on first submission."
    ]),
    ("Customer Case Study 2: Industrial Manufacturing", "Smart Factory IoT Material Traceability", [
        "Challenge: Unstructured engineering drawings and maintenance tickets slowing assembly line diagnostics.",
        "Solution: Amazon Bedrock multimodal visual inspection integrated with edge inference stations.",
        "Impact: 38% decrease in equipment downtime and real-time technician assistance in native language."
    ]),
    ("Customer Case Study 3: ASEAN Omnichannel Retail", "Personalization Engine for 8M Consumers", [
        "Challenge: Static customer loyalty programs with high cart abandonment on mobile.",
        "Solution: Real-time vector recommendation engine on OpenSearch Serverless.",
        "Impact: 22% increase in average basket value and 4.2x engagement on promotional campaigns."
    ]),
    ("Observability & Telemetry Stack", "Full-Stack Tracing with Amazon CloudWatch & OpenTelemetry", [
        "End-to-end tracing capturing prompt latency, token throughput, vector search duration, and DB operations.",
        "Custom CloudWatch metrics tracking user feedback ratio (thumbs up/down) and search abandonment rates.",
        "Automated alerts on inference latency spikes exceeding 1,800ms threshold."
    ]),
    ("Disaster Recovery & Business Continuity", "Multi-Region Active-Passive Architecture", [
        "Cross-region S3 replication with DynamoDB Global Tables ensuring RPO < 15 seconds.",
        "Automated Route 53 health check failover to secondary AWS region with RTO < 4 minutes.",
        "Quarterly automated disaster recovery chaos engineering drills validated by cloud security teams."
    ]),
    ("Team Enablement & Operating Model", "Cloud CoE & Skills Transformation", [
        "Comprehensive role-based learning tracks for developers, security architects, and prompt engineers.",
        "Governance review board charter ensuring responsible AI principles and bias prevention.",
        "Internal community of practice hosting bi-weekly architecture brown-bag sessions."
    ]),
    ("Continuous Modernization & Roadmap", "Next-Generation Capabilities for 2026-2027", [
        "Real-time voice agent integration utilizing Amazon Bedrock streaming audio APIs.",
        "Automated synthetic document generation for high-volume scenario simulations and training datasets.",
        "On-premise hybrid cloud inference support via AWS Outposts for high-security manufacturing enclaves."
    ]),
    ("Commercial Delivery & Packaging", "Transparent Milestone-Based Engagement Models", [
        "6-Week Production Pilot Accelerator with guaranteed functional delivery and success KPIs.",
        "Enterprise Migration & Governance Activation with tiered regional SLA guarantees.",
        "Ongoing 24/7 Managed Cloud & GenAI Operations with dedicated Site Reliability Engineers."
    ]),
    ("Summary of Business Value Delivered", "Measurable Business Outcomes for Executive Leadership", [
        "Unified knowledge access connecting Slack, Confluence, Jira, Google Drive, and SharePoint into one hub.",
        "Elimination of obsolete document drift through scheduled governance reviews and country head localization.",
        "Proven 3.4x ROI across internal knowledge workers within the first 6 months of enterprise deployment."
    ]),
    ("Next Steps & Executive Call to Action", "Partnering with 1CloudHub on Your GenAI Journey", [
        "Schedule an executive architectural design session with 1CloudHub Principal Cloud Architects.",
        "Initiate a complimentary 2-week knowledge audit and cloud security readiness assessment.",
        "Deploy the 1CloudHub GenAI Accelerator in your dedicated AWS sandbox environment."
    ])
]

# Generate 24 slide files
slides_dir = os.path.join(temp_dir, 'ppt', 'slides')
for idx, (title, sub, bullets) in enumerate(slide_titles, start=1):
    slide_xml_path = os.path.join(slides_dir, f'slide{idx}.xml')
    bullet_xml = "".join([f'<a:p><a:pPr marL="285750" indent="-285750"/><a:r><a:rPr lang="en-US" sz="1400"/><a:t>• {b}</a:t></a:r></a:p>' for b in bullets])
    content = f'''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
  <p:cSld>
    <p:spTree>
      <p:nvGrpSpPr>
        <p:cNvPr id="1" name=""/>
        <p:cNvGrpSpPr/>
        <p:nvPr/>
      </p:nvGrpSpPr>
      <p:grpSpPr>
        <a:xfrm>
          <a:off x="0" y="0"/>
          <a:ext cx="0" cy="0"/>
          <a:chOff x="0" y="0"/>
          <a:chExt cx="0" cy="0"/>
        </a:xfrm>
      </p:grpSpPr>
      <p:sp>
        <p:nvSpPr>
          <p:cNvPr id="2" name="Title {idx}"/>
          <p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr>
          <p:nvPr><p:ph type="title"/></p:nvPr>
        </p:nvSpPr>
        <p:spPr>
          <a:xfrm>
            <a:off x="457200" y="457200"/>
            <a:ext cx="8229600" cy="1000000"/>
          </a:xfrm>
          <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
        </p:spPr>
        <p:txBody>
          <a:bodyPr/>
          <a:lstStyle/>
          <a:p><a:r><a:rPr lang="en-US" sz="2600" b="1"/><a:t>[Slide {idx}] {title}</a:t></a:r></a:p>
        </p:txBody>
      </p:sp>
      <p:sp>
        <p:nvSpPr>
          <p:cNvPr id="3" name="Subtitle {idx}"/>
          <p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr>
          <p:nvPr><p:ph type="subTitle"/></p:nvPr>
        </p:nvSpPr>
        <p:spPr>
          <a:xfrm>
            <a:off x="457200" y="1500000"/>
            <a:ext cx="8229600" cy="600000"/>
          </a:xfrm>
          <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
        </p:spPr>
        <p:txBody>
          <a:bodyPr/>
          <a:lstStyle/>
          <a:p><a:r><a:rPr lang="en-US" sz="1500" i="1"/><a:t>{sub}</a:t></a:r></a:p>
        </p:txBody>
      </p:sp>
      <p:sp>
        <p:nvSpPr>
          <p:cNvPr id="4" name="Content {idx}"/>
          <p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr>
          <p:nvPr><p:ph type="body"/></p:nvPr>
        </p:nvSpPr>
        <p:spPr>
          <a:xfrm>
            <a:off x="457200" y="2200000"/>
            <a:ext cx="8229600" cy="2600000"/>
          </a:xfrm>
          <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
        </p:spPr>
        <p:txBody>
          <a:bodyPr/>
          <a:lstStyle/>
          {bullet_xml}
        </p:txBody>
      </p:sp>
    </p:spTree>
  </p:cSld>
</p:sld>'''
    with open(slide_xml_path, 'w', encoding='utf-8') as f:
        f.write(content)

# Update ppt/presentation.xml
presentation_xml_path = os.path.join(temp_dir, 'ppt', 'presentation.xml')
sld_items = "".join([f'<p:sldId id="{255 + i}" r:id="rId{i}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/>' for i in range(1, 25)])
pres_content = f'''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:sldIdLst>
    {sld_items}
  </p:sldIdLst>
</p:presentation>'''
with open(presentation_xml_path, 'w', encoding='utf-8') as f:
    f.write(pres_content)

# Update ppt/_rels/presentation.xml.rels
pres_rels_path = os.path.join(temp_dir, 'ppt', '_rels', 'presentation.xml.rels')
rel_items = "".join([f'<Relationship Id="rId{i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide{i}.xml"/>' for i in range(1, 25)])
pres_rels_content = f'''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  {rel_items}
</Relationships>'''
with open(pres_rels_path, 'w', encoding='utf-8') as f:
    f.write(pres_rels_content)

# Update [Content_Types].xml
ct_path = os.path.join(temp_dir, '[Content_Types].xml')
slide_types = "".join([f'<Override PartName="/ppt/slides/slide{i}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>' for i in range(1, 25)])
ct_content = f'''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  {slide_types}
</Types>'''
with open(ct_path, 'w', encoding='utf-8') as f:
    f.write(ct_content)

# Re-zip into dest_pptx
if os.path.exists(dest_pptx):
    os.remove(dest_pptx)

with zipfile.ZipFile(dest_pptx, 'w', zipfile.ZIP_DEFLATED) as zf:
    for root, dirs, files in os.walk(temp_dir):
        for file in files:
            full_path = os.path.join(root, file)
            rel_path = os.path.relpath(full_path, temp_dir)
            zf.write(full_path, rel_path)

print(f"Created 24-slide PPTX deck at: {dest_pptx}")
