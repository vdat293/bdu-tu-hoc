// IPv4 CIDR parsing, validation, overlap checks, and auto-subnet derivation
// for INF1003 guides (Bài 1, Bài 3, Bài 4).

const IPV4_PART = /^(?:0|[1-9]\d{0,2})$/;

export function parseIpv4(raw) {
  const str = String(raw ?? '').trim();
  const parts = str.split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!IPV4_PART.test(part)) return null;
    const num = Number(part);
    if (num < 0 || num > 255) return null;
    value = ((value << 8) | num) >>> 0;
  }
  return value;
}

export function intToIpv4(num) {
  const n = num >>> 0;
  return `${(n >>> 24) & 255}.${(n >>> 16) & 255}.${(n >>> 8) & 255}.${n & 255}`;
}

export function parseCidr(raw) {
  const str = String(raw ?? '').trim();
  const slash = str.indexOf('/');
  if (slash <= 0) return null;
  const ipStr = str.slice(0, slash);
  const prefixStr = str.slice(slash + 1);
  if (!/^(?:0|[1-9]\d?)$/.test(prefixStr)) return null;
  const prefix = Number(prefixStr);
  if (prefix < 0 || prefix > 32) return null;
  const ip = parseIpv4(ipStr);
  if (ip === null) return null;
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  const network = (ip & mask) >>> 0;
  const size = prefix === 0 ? 0x100000000 : 2 ** (32 - prefix);
  const broadcast = (network + size - 1) >>> 0;
  return {
    ip,
    prefix,
    mask,
    network,
    broadcast,
    size,
    canonical: ip === network,
    normalized: `${intToIpv4(network)}/${prefix}`
  };
}

export function isValidAwsCidr(raw, { minPrefix = 16, maxPrefix = 28 } = {}) {
  const parsed = parseCidr(raw);
  if (!parsed || !parsed.canonical) return false;
  return parsed.prefix >= minPrefix && parsed.prefix <= maxPrefix;
}

export function cidrContains(parentRaw, childRaw) {
  const parent = typeof parentRaw === 'string' ? parseCidr(parentRaw) : parentRaw;
  const child = typeof childRaw === 'string' ? parseCidr(childRaw) : childRaw;
  if (!parent || !child) return false;
  return child.prefix >= parent.prefix && child.network >= parent.network && child.broadcast <= parent.broadcast;
}

export function cidrsOverlap(aRaw, bRaw) {
  const a = typeof aRaw === 'string' ? parseCidr(aRaw) : aRaw;
  const b = typeof bRaw === 'string' ? parseCidr(bRaw) : bRaw;
  if (!a || !b) return false;
  return a.network <= b.broadcast && b.network <= a.broadcast;
}

// AWS reserves the first 4 IP addresses (.0, .1, .2, .3) and the last address
// (broadcast) in every subnet.
export function isUsableAwsIpInCidr(ipRaw, cidrRaw) {
  const ip = parseIpv4(ipRaw);
  const cidr = typeof cidrRaw === 'string' ? parseCidr(cidrRaw) : cidrRaw;
  if (ip === null || !cidr || !cidr.canonical) return false;
  return ip >= cidr.network + 4 && ip <= cidr.broadcast - 1;
}

export function deriveSubnetFromVpc(vpcCidrRaw, { offset = 0, index = 0, subnetCount = 8, defaultCidr = '' } = {}) {
  const vpc = parseCidr(vpcCidrRaw);
  if (!vpc || !vpc.canonical || vpc.prefix < 16 || vpc.prefix > 28) {
    return defaultCidr;
  }
  // Preferred /24 at the standard offset (e.g. .0, .1, .10, .11, .20, .21, .30, .31)
  if (vpc.prefix <= 24) {
    const preferredStart = (vpc.network + offset * 256) >>> 0;
    const preferredEnd = (preferredStart + 255) >>> 0;
    if (preferredStart >= vpc.network && preferredEnd <= vpc.broadcast) {
      return `${intToIpv4(preferredStart)}/24`;
    }
  }
  // Fallback: pack subnets evenly inside smaller VPCs (e.g. /22, /24, /25)
  const needed = Math.max(1, subnetCount);
  const extraBits = Math.ceil(Math.log2(needed));
  const targetPrefix = Math.min(28, Math.max(24, vpc.prefix + extraBits));
  const blockSize = 2 ** (32 - targetPrefix);
  const start = (vpc.network + index * blockSize) >>> 0;
  const end = (start + blockSize - 1) >>> 0;
  if (start >= vpc.network && end <= vpc.broadcast) {
    return `${intToIpv4(start)}/${targetPrefix}`;
  }
  return defaultCidr || vpc.normalized;
}

export function cidrShellGlob(cidrRaw) {
  const parsed = parseCidr(cidrRaw);
  if (!parsed) return '';
  const parts = intToIpv4(parsed.network).split('.');
  if (parsed.prefix >= 24) return `${parts[0]}.${parts[1]}.${parts[2]}.*`;
  if (parsed.prefix >= 16) return `${parts[0]}.${parts[1]}.*`;
  return `${parts[0]}.*`;
}

export function cidrSampleWildcard(cidrRaw) {
  const parsed = parseCidr(cidrRaw);
  if (!parsed) return '';
  const parts = intToIpv4(parsed.network).split('.');
  if (parsed.prefix >= 24) return `${parts[0]}.${parts[1]}.${parts[2]}.x`;
  if (parsed.prefix >= 16) return `${parts[0]}.${parts[1]}.x.x`;
  return `${parts[0]}.x.x.x`;
}

export function cidrSampleIp(cidrRaw, preferredHost = 25) {
  const parsed = parseCidr(cidrRaw);
  if (!parsed) return '';
  const maxHost = parsed.size - 2;
  const host = preferredHost >= 4 && preferredHost <= maxHost ? preferredHost : Math.min(maxHost, 5);
  return intToIpv4((parsed.network + host) >>> 0);
}

export function resolveLessonNetwork(networkConfig, customVars = {}) {
  const vpcs = Array.isArray(networkConfig?.vpcs) ? networkConfig.vpcs : [];
  const vars = {};
  const autoSubnets = {};
  const errors = {};
  let hasCustom = false;

  const resolvedVpcs = [];

  for (const vpc of vpcs) {
    const rawVpc = String(customVars?.[vpc.key] ?? '').trim();
    if (rawVpc) hasCustom = true;
    let effectiveVpc = vpc.defaultCidr;
    if (rawVpc) {
      if (isValidAwsCidr(rawVpc, { minPrefix: 16, maxPrefix: 28 })) {
        effectiveVpc = parseCidr(rawVpc).normalized;
      } else {
        errors[vpc.key] = 'CIDR VPC không hợp lệ (cần IPv4 dạng a.b.c.d/16 đến /28, phần host bằng 0, ví dụ 10.50.0.0/16).';
      }
    }
    vars[vpc.key] = effectiveVpc;
    resolvedVpcs.push({ vpc, effectiveVpc, parsed: parseCidr(effectiveVpc) });

    const subnets = Array.isArray(vpc.subnets) ? vpc.subnets : [];
    const resolvedSubnets = [];

    subnets.forEach((subnet, index) => {
      const derived = deriveSubnetFromVpc(effectiveVpc, {
        offset: subnet.offset ?? index,
        index,
        subnetCount: subnets.length,
        defaultCidr: subnet.defaultCidr
      });
      autoSubnets[subnet.key] = derived;

      const rawSub = String(customVars?.[subnet.key] ?? '').trim();
      if (rawSub) hasCustom = true;
      let effectiveSub = derived;
      if (rawSub) {
        if (!isValidAwsCidr(rawSub, { minPrefix: 16, maxPrefix: 28 })) {
          errors[subnet.key] = 'CIDR subnet không hợp lệ (cần IPv4 /16 đến /28, phần host bằng 0).';
        } else {
          const parsedSub = parseCidr(rawSub);
          if (!cidrContains(effectiveVpc, parsedSub)) {
            errors[subnet.key] = `Subnet ${parsedSub.normalized} nằm ngoài VPC ${effectiveVpc}.`;
          } else {
            effectiveSub = parsedSub.normalized;
          }
        }
      }
      vars[subnet.key] = effectiveSub;
      resolvedSubnets.push({ subnet, effectiveSub, parsed: parseCidr(effectiveSub) });
    });

    // Check subnet overlaps within this VPC
    for (let i = 0; i < resolvedSubnets.length; i++) {
      for (let j = i + 1; j < resolvedSubnets.length; j++) {
        const a = resolvedSubnets[i];
        const b = resolvedSubnets[j];
        if (a.parsed && b.parsed && cidrsOverlap(a.parsed, b.parsed)) {
          const msg = `Trùng dải IP với ${b.subnet.name} (${b.effectiveSub}).`;
          if (!errors[a.subnet.key]) errors[a.subnet.key] = msg;
          if (!errors[b.subnet.key]) errors[b.subnet.key] = `Trùng dải IP với ${a.subnet.name} (${a.effectiveSub}).`;
        }
      }
    }
  }

  // Check VPC overlaps across VPCs (important for VPC Peering)
  for (let i = 0; i < resolvedVpcs.length; i++) {
    for (let j = i + 1; j < resolvedVpcs.length; j++) {
      const a = resolvedVpcs[i];
      const b = resolvedVpcs[j];
      if (a.parsed && b.parsed && cidrsOverlap(a.parsed, b.parsed)) {
        if (!errors[a.vpc.key]) errors[a.vpc.key] = `Trùng dải IP với ${b.vpc.name} (${b.effectiveVpc}) — không thể VPC Peering.`;
        if (!errors[b.vpc.key]) errors[b.vpc.key] = `Trùng dải IP với ${a.vpc.name} (${a.effectiveVpc}) — không thể VPC Peering.`;
      }
    }
  }

  // Derive convenience tokens for scripts, examples, and captions
  if (vars.CM_SUBNET_CIDR) {
    vars.CM_SUBNET_GLOB = cidrShellGlob(vars.CM_SUBNET_CIDR);
    vars.CM_SUBNET_SAMPLE = cidrSampleWildcard(vars.CM_SUBNET_CIDR);
  }
  if (vars.DN_SUBNET_CIDR) {
    vars.DN_SUBNET_GLOB = cidrShellGlob(vars.DN_SUBNET_CIDR);
    vars.DN_SUBNET_SAMPLE = cidrSampleWildcard(vars.DN_SUBNET_CIDR);
  }
  const fePrimary = vars.SUBNET_FE_A || vars.SUBNET_APP_A;
  if (fePrimary) {
    vars.FE_IP_EXAMPLE = cidrSampleIp(fePrimary, 25);
    vars.FE_SUBNET_A_SAMPLE = cidrSampleWildcard(fePrimary);
  }
  if (vars.SUBNET_BE_A) {
    vars.BE_SUBNET_A_SAMPLE = cidrSampleWildcard(vars.SUBNET_BE_A);
  }

  return {
    vars,
    autoSubnets,
    errors,
    hasCustom,
    hasError: Object.keys(errors).length > 0
  };
}

export function getNetworkConfigKeys(networkConfig) {
  const keys = [];
  for (const vpc of networkConfig?.vpcs || []) {
    keys.push(vpc.key);
    for (const subnet of vpc.subnets || []) {
      keys.push(subnet.key);
    }
  }
  return keys;
}

// Rewrites the default VPC/subnet CIDRs in Bài 1's CloudShell start script
// when the user customizes network settings.
export function applyScriptNetwork(script, vars) {
  const text = String(script ?? '');
  if (!text || !vars) return text;
  const vpc = isValidAwsCidr(vars.VPC_CIDR) ? parseCidr(vars.VPC_CIDR).normalized : '10.0.0.0/16';
  const fe = isValidAwsCidr(vars.SUBNET_FE) ? parseCidr(vars.SUBNET_FE).normalized : '10.0.1.0/24';
  const be = isValidAwsCidr(vars.SUBNET_BE) ? parseCidr(vars.SUBNET_BE).normalized : '10.0.2.0/24';
  const db = isValidAwsCidr(vars.SUBNET_DB) ? parseCidr(vars.SUBNET_DB).normalized : '10.0.3.0/24';
  if (vpc === '10.0.0.0/16' && fe === '10.0.1.0/24' && be === '10.0.2.0/24' && db === '10.0.3.0/24') {
    return text;
  }
  return text
    .replaceAll('bdu-vpc (10.0.0.0/16)', `bdu-vpc (${vpc})`)
    .replaceAll('--cidr-block 10.0.0.0/16', `--cidr-block ${vpc}`)
    .replaceAll('mk_subnet bdu-fe-subnet 10.0.1.0/24', `mk_subnet bdu-fe-subnet ${fe}`)
    .replaceAll('mk_subnet bdu-be-subnet 10.0.2.0/24', `mk_subnet bdu-be-subnet ${be}`)
    .replaceAll('mk_subnet bdu-db-subnet 10.0.3.0/24', `mk_subnet bdu-db-subnet ${db}`);
}
