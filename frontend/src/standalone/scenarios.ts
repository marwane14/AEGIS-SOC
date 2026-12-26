import type {
  BusinessCriticality,
  LinkState,
  ScenarioSummary,
  ServiceInfo,
  Severity,
  WinConditionType,
  Zone,
} from '../types/simulation';

export interface StandaloneVulnSeed {
  id: string;
  name: string;
  service: string;
  severity: Severity;
  exploitable: boolean;
}

export interface StandaloneNodeSeed {
  id: string;
  label: string;
  role: string;
  zone: Zone;
  ip: string;
  os: string;
  business_criticality: BusinessCriticality;
  downtime_cost_per_tick_eur: number;
  sla_weight: number;
  is_critical_target?: boolean;
  x: number;
  y: number;
  has_credentials_for?: string[];
  services: Array<Omit<ServiceInfo, 'running'> & { running?: boolean }>;
  vulnerabilities?: StandaloneVulnSeed[];
}

export interface StandaloneLinkSeed {
  id: string;
  source: string;
  target: string;
  protocol: string;
  port: number;
  bidirectional?: boolean;
  state?: LinkState;
}

export interface StandaloneScenarioConfig {
  id: string;
  name: string;
  sector: string;
  description: string;
  difficulty: 'standard' | 'hard';
  max_ticks: number;
  win_condition: WinConditionType;
  red_targets: string[];
  initial_red_nodes: string[];
  initial_red_entry_mode: 'compromised' | 'scanned';
  nodes: StandaloneNodeSeed[];
  links: StandaloneLinkSeed[];
}

export const HOSPITAL_RANSOMWARE_SCENARIO: StandaloneScenarioConfig = {
  id: 'hospital-ransomware',
  name: 'Hôpital — Ransomware via Phishing',
  sector: 'Santé / CHU',
  description:
    "Un poste d'accueil a ouvert une pièce jointe piégée. L'attaquant tente de pivoter vers l'Active Directory puis de chiffrer la base de dossiers patients et le serveur de sauvegardes sans interrompre les soins critiques.",
  difficulty: 'standard',
  max_ticks: 60,
  win_condition: 'encrypt_targets',
  red_targets: ['db-patients', 'backup-01'],
  initial_red_nodes: ['ws-reception'],
  initial_red_entry_mode: 'compromised',
  nodes: [
    {
      id: 'edge-fw',
      label: 'Firewall Périmétrique',
      role: 'Perimeter Firewall',
      zone: 'dmz',
      ip: '10.10.0.1',
      os: 'FortiOS 7.4',
      business_criticality: 'high',
      downtime_cost_per_tick_eur: 600,
      sla_weight: 12.0,
      x: 80,
      y: 220,
      services: [{ name: 'https-gateway', port: 443, protocol: 'TCP', version: '7.4.2' }],
    },
    {
      id: 'web-portal',
      label: 'Portail Patient Web',
      role: 'Patient Portal',
      zone: 'dmz',
      ip: '10.10.1.10',
      os: 'Ubuntu 24.04',
      business_criticality: 'medium',
      downtime_cost_per_tick_eur: 300,
      sla_weight: 8.0,
      x: 240,
      y: 120,
      services: [{ name: 'nginx', port: 443, protocol: 'TCP', version: '1.24' }],
      vulnerabilities: [
        {
          id: 'CVE-2025-4102',
          name: 'Portal SSRF',
          service: 'nginx',
          severity: 'medium',
          exploitable: true,
        },
      ],
    },
    {
      id: 'ws-reception',
      label: 'Poste Accueil',
      role: 'Employee Workstation',
      zone: 'internal',
      ip: '10.20.1.14',
      os: 'Windows 11 Pro',
      business_criticality: 'low',
      downtime_cost_per_tick_eur: 80,
      sla_weight: 5.0,
      x: 260,
      y: 320,
      has_credentials_for: ['ws-radiology', 'ad-01'],
      services: [{ name: 'smb', port: 445, protocol: 'TCP', version: '3.1.1' }],
      vulnerabilities: [
        {
          id: 'CVE-2025-1011',
          name: 'Macro Phishing Payload',
          service: 'smb',
          severity: 'high',
          exploitable: true,
        },
      ],
    },
    {
      id: 'ws-radiology',
      label: 'Poste Radiologie',
      role: 'Clinical Workstation',
      zone: 'internal',
      ip: '10.20.1.22',
      os: 'Windows 11 Enterprise',
      business_criticality: 'medium',
      downtime_cost_per_tick_eur: 450,
      sla_weight: 10.0,
      x: 450,
      y: 360,
      has_credentials_for: ['app-ehr'],
      services: [{ name: 'rdp', port: 3389, protocol: 'TCP', version: '10.0' }],
      vulnerabilities: [
        {
          id: 'CVE-2025-2219',
          name: 'Weak RDP Session Token',
          service: 'rdp',
          severity: 'high',
          exploitable: true,
        },
      ],
    },
    {
      id: 'ad-01',
      label: 'Active Directory',
      role: 'Domain Controller',
      zone: 'internal',
      ip: '10.20.0.5',
      os: 'Windows Server 2022',
      business_criticality: 'critical',
      downtime_cost_per_tick_eur: 1400,
      sla_weight: 18.0,
      x: 470,
      y: 190,
      has_credentials_for: ['app-ehr', 'db-patients', 'backup-01'],
      services: [
        { name: 'ldap', port: 389, protocol: 'TCP', version: 'AD-2022' },
        { name: 'kerberos', port: 88, protocol: 'TCP', version: '5.0' },
      ],
      vulnerabilities: [
        {
          id: 'CVE-2025-3301',
          name: 'Kerberoasting Misconfiguration',
          service: 'kerberos',
          severity: 'critical',
          exploitable: true,
        },
      ],
    },
    {
      id: 'app-ehr',
      label: 'Serveur Dossiers (EHR)',
      role: 'Application Server',
      zone: 'restricted',
      ip: '10.30.1.10',
      os: 'RHEL 9',
      business_criticality: 'critical',
      downtime_cost_per_tick_eur: 1800,
      sla_weight: 17.0,
      x: 680,
      y: 140,
      has_credentials_for: ['db-patients'],
      services: [{ name: 'ehr-api', port: 8443, protocol: 'TCP', version: '4.8' }],
      vulnerabilities: [
        {
          id: 'CVE-2025-5120',
          name: 'EHR Service Token Reuse',
          service: 'ehr-api',
          severity: 'high',
          exploitable: true,
        },
      ],
    },
    {
      id: 'db-patients',
      label: 'Base Patients Critique',
      role: 'Critical Database',
      zone: 'restricted',
      ip: '10.30.2.50',
      os: 'PostgreSQL 16 / RHEL 9',
      business_criticality: 'critical',
      downtime_cost_per_tick_eur: 2500,
      sla_weight: 20.0,
      is_critical_target: true,
      x: 860,
      y: 180,
      services: [{ name: 'postgresql', port: 5432, protocol: 'TCP', version: '16.3' }],
      vulnerabilities: [
        {
          id: 'CVE-2025-6090',
          name: 'Privileged Backup Agent Flaw',
          service: 'postgresql',
          severity: 'critical',
          exploitable: true,
        },
      ],
    },
    {
      id: 'backup-01',
      label: 'Serveur Sauvegardes',
      role: 'Backup Vault',
      zone: 'restricted',
      ip: '10.30.2.90',
      os: 'Linux Appliance',
      business_criticality: 'high',
      downtime_cost_per_tick_eur: 900,
      sla_weight: 10.0,
      is_critical_target: true,
      x: 860,
      y: 340,
      services: [{ name: 'veeam-agent', port: 9443, protocol: 'TCP', version: '12.1' }],
      vulnerabilities: [
        {
          id: 'CVE-2025-7741',
          name: 'Unprotected Snapshot API',
          service: 'veeam-agent',
          severity: 'high',
          exploitable: true,
        },
      ],
    },
  ],
  links: [
    { id: 'l-fw-web', source: 'edge-fw', target: 'web-portal', protocol: 'HTTPS', port: 443 },
    { id: 'l-fw-rec', source: 'edge-fw', target: 'ws-reception', protocol: 'HTTPS', port: 443 },
    { id: 'l-rec-rad', source: 'ws-reception', target: 'ws-radiology', protocol: 'SMB', port: 445 },
    { id: 'l-rec-ad', source: 'ws-reception', target: 'ad-01', protocol: 'LDAP', port: 389 },
    { id: 'l-rad-ehr', source: 'ws-radiology', target: 'app-ehr', protocol: 'HTTPS', port: 8443 },
    { id: 'l-ad-ehr', source: 'ad-01', target: 'app-ehr', protocol: 'Kerberos', port: 88 },
    { id: 'l-ad-db', source: 'ad-01', target: 'db-patients', protocol: 'LDAP', port: 389 },
    { id: 'l-ad-bkp', source: 'ad-01', target: 'backup-01', protocol: 'HTTPS', port: 9443 },
    { id: 'l-ehr-db', source: 'app-ehr', target: 'db-patients', protocol: 'PostgreSQL', port: 5432 },
    { id: 'l-db-bkp', source: 'db-patients', target: 'backup-01', protocol: 'TLS', port: 9443 },
  ],
};

export const FINTECH_EXFILTRATION_SCENARIO: StandaloneScenarioConfig = {
  id: 'fintech-exfiltration',
  name: 'Banque / Fintech — Intrusion Web & Exfiltration',
  sector: 'Finance / Paiements',
  description:
    "Un acteur avancé sonde le serveur Web DMZ exposé pour exploiter une faille applicative, pivoter via le bastion Ops et l'Active Directory, puis exfiltrer la base clients critique tout en évitant la détection.",
  difficulty: 'hard',
  max_ticks: 65,
  win_condition: 'exfiltrate_target',
  red_targets: ['db-vault'],
  initial_red_nodes: ['web-dmz'],
  initial_red_entry_mode: 'scanned',
  nodes: [
    {
      id: 'edge-fw',
      label: 'Firewall Périmétrique',
      role: 'Perimeter Firewall',
      zone: 'dmz',
      ip: '172.16.0.1',
      os: 'Palo Alto PAN-OS',
      business_criticality: 'critical',
      downtime_cost_per_tick_eur: 1500,
      sla_weight: 14.0,
      x: 80,
      y: 220,
      services: [{ name: 'tls-edge', port: 443, protocol: 'TCP', version: '11.1' }],
    },
    {
      id: 'web-dmz',
      label: 'Serveur Web DMZ',
      role: 'Public Web Portal',
      zone: 'dmz',
      ip: '172.16.1.20',
      os: 'Debian 12',
      business_criticality: 'high',
      downtime_cost_per_tick_eur: 1100,
      sla_weight: 12.0,
      x: 250,
      y: 130,
      has_credentials_for: ['api-gw', 'bastion-01'],
      services: [{ name: 'web-frontend', port: 443, protocol: 'TCP', version: '3.2' }],
      vulnerabilities: [
        {
          id: 'CVE-2025-8801',
          name: 'DMZ Deserialization RCE',
          service: 'web-frontend',
          severity: 'critical',
          exploitable: true,
        },
      ],
    },
    {
      id: 'api-gw',
      label: 'API Paiements',
      role: 'Payment API Gateway',
      zone: 'dmz',
      ip: '172.16.1.30',
      os: 'Alpine Linux',
      business_criticality: 'critical',
      downtime_cost_per_tick_eur: 2200,
      sla_weight: 16.0,
      x: 250,
      y: 320,
      has_credentials_for: ['app-ledger'],
      services: [{ name: 'payment-api', port: 8443, protocol: 'TCP', version: '2.9' }],
      vulnerabilities: [
        {
          id: 'CVE-2025-8840',
          name: 'JWT Audience Bypass',
          service: 'payment-api',
          severity: 'high',
          exploitable: true,
        },
      ],
    },
    {
      id: 'bastion-01',
      label: 'Bastion Ops SSH',
      role: 'Jump Host',
      zone: 'internal',
      ip: '172.16.10.5',
      os: 'Ubuntu 24.04 LTS',
      business_criticality: 'medium',
      downtime_cost_per_tick_eur: 350,
      sla_weight: 8.0,
      x: 460,
      y: 130,
      has_credentials_for: ['ad-01', 'app-ledger'],
      services: [{ name: 'openssh', port: 22, protocol: 'TCP', version: '9.6' }],
      vulnerabilities: [
        {
          id: 'CVE-2025-9012',
          name: 'Forwarded SSH Agent Abuse',
          service: 'openssh',
          severity: 'high',
          exploitable: true,
        },
      ],
    },
    {
      id: 'ws-trader',
      label: 'Poste Opérateur',
      role: 'Analyst Workstation',
      zone: 'internal',
      ip: '172.16.10.42',
      os: 'Windows 11 Pro',
      business_criticality: 'low',
      downtime_cost_per_tick_eur: 200,
      sla_weight: 5.0,
      x: 460,
      y: 350,
      has_credentials_for: ['ad-01'],
      services: [{ name: 'winrm', port: 5985, protocol: 'TCP', version: '3.0' }],
    },
    {
      id: 'ad-01',
      label: 'Active Directory',
      role: 'Identity Controller',
      zone: 'internal',
      ip: '172.16.10.2',
      os: 'Windows Server 2022',
      business_criticality: 'critical',
      downtime_cost_per_tick_eur: 1600,
      sla_weight: 15.0,
      x: 650,
      y: 240,
      has_credentials_for: ['app-ledger', 'db-vault'],
      services: [{ name: 'ldap', port: 389, protocol: 'TCP', version: 'AD-2022' }],
      vulnerabilities: [
        {
          id: 'CVE-2025-9105',
          name: 'ADCS Template Escalation',
          service: 'ldap',
          severity: 'critical',
          exploitable: true,
        },
      ],
    },
    {
      id: 'app-ledger',
      label: 'Core Banking App',
      role: 'Ledger Application',
      zone: 'restricted',
      ip: '172.16.20.15',
      os: 'RHEL 9',
      business_criticality: 'critical',
      downtime_cost_per_tick_eur: 2600,
      sla_weight: 15.0,
      x: 780,
      y: 130,
      has_credentials_for: ['db-vault'],
      services: [{ name: 'ledger-svc', port: 8080, protocol: 'TCP', version: '5.4' }],
      vulnerabilities: [
        {
          id: 'CVE-2025-9220',
          name: 'Internal gRPC Auth Bypass',
          service: 'ledger-svc',
          severity: 'high',
          exploitable: true,
        },
      ],
    },
    {
      id: 'db-vault',
      label: 'Base Clients Critique',
      role: 'Critical Vault DB',
      zone: 'restricted',
      ip: '172.16.20.99',
      os: 'PostgreSQL 16 / RHEL 9',
      business_criticality: 'critical',
      downtime_cost_per_tick_eur: 3500,
      sla_weight: 15.0,
      is_critical_target: true,
      x: 900,
      y: 260,
      services: [{ name: 'postgresql', port: 5432, protocol: 'TCP', version: '16.3' }],
      vulnerabilities: [
        {
          id: 'CVE-2025-9400',
          name: 'Read-Replica Export Misconfig',
          service: 'postgresql',
          severity: 'high',
          exploitable: true,
        },
      ],
    },
  ],
  links: [
    { id: 'l-fw-web', source: 'edge-fw', target: 'web-dmz', protocol: 'HTTPS', port: 443 },
    { id: 'l-fw-api', source: 'edge-fw', target: 'api-gw', protocol: 'HTTPS', port: 8443 },
    { id: 'l-web-api', source: 'web-dmz', target: 'api-gw', protocol: 'HTTPS', port: 8443 },
    { id: 'l-web-bastion', source: 'web-dmz', target: 'bastion-01', protocol: 'SSH', port: 22 },
    { id: 'l-bastion-ad', source: 'bastion-01', target: 'ad-01', protocol: 'LDAP', port: 389 },
    { id: 'l-bastion-ledger', source: 'bastion-01', target: 'app-ledger', protocol: 'SSH', port: 22 },
    { id: 'l-api-ledger', source: 'api-gw', target: 'app-ledger', protocol: 'gRPC', port: 8080 },
    { id: 'l-trader-ad', source: 'ws-trader', target: 'ad-01', protocol: 'LDAP', port: 389 },
    { id: 'l-ad-ledger', source: 'ad-01', target: 'app-ledger', protocol: 'Kerberos', port: 88 },
    { id: 'l-ad-vault', source: 'ad-01', target: 'db-vault', protocol: 'LDAP', port: 389 },
    { id: 'l-ledger-vault', source: 'app-ledger', target: 'db-vault', protocol: 'PostgreSQL', port: 5432 },
  ],
};

export const STANDALONE_SCENARIOS: Record<string, StandaloneScenarioConfig> = {
  [HOSPITAL_RANSOMWARE_SCENARIO.id]: HOSPITAL_RANSOMWARE_SCENARIO,
  [FINTECH_EXFILTRATION_SCENARIO.id]: FINTECH_EXFILTRATION_SCENARIO,
};

export const STANDALONE_SCENARIO_SUMMARIES: ScenarioSummary[] = Object.values(
  STANDALONE_SCENARIOS,
).map((s) => ({
  id: s.id,
  name: s.name,
  sector: s.sector,
  description: s.description,
  difficulty: s.difficulty,
  node_count: s.nodes.length,
  max_ticks: s.max_ticks,
  win_condition: s.win_condition,
}));
