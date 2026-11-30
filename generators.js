// Утилиты парсинга IP/CIDR/доменов и генераторы конфигов для разных роутеров

const IPV4_REGEX = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
const CIDR_REGEX = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}\/([0-9]|[12]\d|3[0-2])$/;
const DOMAIN_REGEX = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

function prefixToMask(prefix) {
  const p = Number(prefix);
  if (!Number.isInteger(p) || p < 0 || p > 32) return '255.255.255.255';
  const maskInt = p === 0 ? 0 : (~0 << (32 - p)) >>> 0;
  return [
    (maskInt >>> 24) & 255,
    (maskInt >>> 16) & 255,
    (maskInt >>> 8) & 255,
    maskInt & 255
  ].join('.');
}

function maskToPrefix(mask) {
  if (!IPV4_REGEX.test(mask)) return null;
  const parts = mask.split('.').map(Number);
  const num = ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
  const bin = num.toString(2).padStart(32, '0');
  if (!/^1*0*$/.test(bin)) return null;
  return bin.indexOf('0') === -1 ? 32 : bin.indexOf('0');
}

function parseCustomEntries(rawText) {
  const cidrs = [];
  const domains = [];
  const tokens = rawText
    .split(/[\r\n,;]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  for (const token of tokens) {
    if (CIDR_REGEX.test(token)) {
      cidrs.push(token);
    } else if (IPV4_REGEX.test(token)) {
      cidrs.push(`${token}/32`);
    } else {
      const cleaned = token.replace(/^https?:\/\//i, '').replace(/\/.*$/, '').toLowerCase();
      if (DOMAIN_REGEX.test(cleaned)) {
        domains.push(cleaned);
      }
    }
  }
  return { cidrs, domains };
}

function chunkArray(items, size) {
  if (items.length === 0) return [[]];
  const chunks = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

function collectEntries(selectedServices, customText, dedupe) {
  const cidrItems = [];
  const domainItems = [];

  for (const svc of selectedServices) {
    for (const c of svc.cidrs) {
      cidrItems.push({ value: c, comment: svc.name });
    }
    for (const d of svc.domains) {
      domainItems.push({ value: d, comment: svc.name });
    }
  }

  const custom = parseCustomEntries(customText);
  for (const c of custom.cidrs) {
    cidrItems.push({ value: c, comment: 'Custom' });
  }
  for (const d of custom.domains) {
    domainItems.push({ value: d, comment: 'Custom' });
  }

  if (!dedupe) {
    return { cidrItems, domainItems };
  }

  const seenCidrs = new Set();
  const uniqueCidrs = [];
  for (const item of cidrItems) {
    if (!seenCidrs.has(item.value)) {
      seenCidrs.add(item.value);
      uniqueCidrs.push(item);
    }
  }

  const seenDomains = new Set();
  const uniqueDomains = [];
  for (const item of domainItems) {
    if (!seenDomains.has(item.value)) {
      seenDomains.add(item.value);
      uniqueDomains.push(item);
    }
  }

  return { cidrItems: uniqueCidrs, domainItems: uniqueDomains };
}

function generateOutput({ format, gateway, listName, includeComments, cidrItems, domainItems }) {
  const gw = (gateway || '0.0.0.0').trim();
  const list = (listName || 'vpn_routes').trim().replace(/[^a-zA-Z0-9_-]/g, '_');

  switch (format) {
    case 'keenetic-bat': {
      // Keenetic позволяет загружать до 1024 маршрутов в одном .bat файле
      const chunks = chunkArray(cidrItems, 1024);
      const files = chunks.map((chunk, idx) => {
        const lines = [];
        if (includeComments) {
          lines.push(`@echo off`);
          lines.push(`REM RouteGen: Keenetic IP routes (part ${idx + 1}/${chunks.length})`);
        }
        for (const item of chunk) {
          const [ip, prefix] = item.value.split('/');
          const mask = prefixToMask(prefix);
          if (includeComments) {
            lines.push(`route ADD ${ip} MASK ${mask} ${gw} REM ${item.comment}`);
          } else {
            lines.push(`route ADD ${ip} MASK ${mask} ${gw}`);
          }
        }
        return {
          filename: chunks.length > 1 ? `keenetic-routes-part${idx + 1}.bat` : 'keenetic-routes.bat',
          content: lines.join('\r\n')
        };
      });
      return { files, ext: 'bat' };
    }

    case 'keenetic-dns': {
      // KeeneticOS 5.0+ DNS-маршруты ограничивают список до 300 доменов
      const chunks = chunkArray(domainItems, 300);
      const files = chunks.map((chunk, idx) => ({
        filename: chunks.length > 1 ? `keenetic-dns-part${idx + 1}.txt` : 'keenetic-dns.txt',
        content: chunk.map((d) => d.value).join('\n')
      }));
      return { files, ext: 'txt' };
    }

    case 'mikrotik-rsc': {
      const lines = includeComments
        ? [`# RouteGen: MikroTik /ip route`, `# Gateway: ${gw}`]
        : [];
      for (const item of cidrItems) {
        const commentPart = includeComments ? ` comment="RouteGen: ${item.comment}"` : '';
        lines.push(`/ip route add dst-address=${item.value} gateway=${gw}${commentPart}`);
      }
      return {
        files: [{ filename: 'mikrotik-routes.rsc', content: lines.join('\n') }],
        ext: 'rsc'
      };
    }

    case 'mikrotik-addrlist': {
      const lines = includeComments
        ? [`# RouteGen: MikroTik Address List "${list}"`, `/ip firewall address-list`]
        : [`/ip firewall address-list`];
      for (const item of cidrItems) {
        const commentPart = includeComments ? ` comment="RouteGen: ${item.comment}"` : '';
        lines.push(`add list=${list} address=${item.value}${commentPart}`);
      }
      return {
        files: [{ filename: 'mikrotik-address-list.rsc', content: lines.join('\n') }],
        ext: 'rsc'
      };
    }

    case 'openwrt-nftset': {
      const lines = includeComments
        ? [`# RouteGen: OpenWrt dnsmasq nftset (fw4)`, `# Положите в /etc/dnsmasq.d/routes.conf`]
        : [];
      for (const item of domainItems) {
        lines.push(`nftset=/${item.value}/4#inet#fw4#${list}`);
      }
      return {
        files: [{ filename: 'openwrt-nftset.conf', content: lines.join('\n') }],
        ext: 'conf'
      };
    }

    case 'openwrt-ipset': {
      const lines = includeComments
        ? [`# RouteGen: OpenWrt dnsmasq ipset`, `# Положите в /etc/dnsmasq.d/routes.conf`]
        : [];
      for (const item of domainItems) {
        lines.push(`ipset=/${item.value}/${list}`);
      }
      return {
        files: [{ filename: 'openwrt-ipset.conf', content: lines.join('\n') }],
        ext: 'conf'
      };
    }

    case 'wireguard-allowed': {
      const listStr = cidrItems.map((i) => i.value).join(', ');
      const content = includeComments
        ? `# Вставьте в секцию [Peer] конфигурации WireGuard / AmneziaWG\nAllowedIPs = ${listStr}`
        : `AllowedIPs = ${listStr}`;
      return {
        files: [{ filename: 'wireguard-allowed-ips.txt', content }],
        ext: 'txt'
      };
    }

    case 'keenetic-kvas': {
      return {
        files: [{
          filename: 'kvas-hosts.txt',
          content: domainItems.map((d) => d.value).join('\n')
        }],
        ext: 'txt'
      };
    }

    case 'amnezia-json': {
      const entries = [
        ...domainItems.map((d) => ({ hostname: d.value })),
        ...cidrItems.map((c) => ({ hostname: c.value, ip: c.value }))
      ];
      return {
        files: [{
          filename: 'amnezia-routes.json',
          content: JSON.stringify(entries, null, 2)
        }],
        ext: 'json'
      };
    }

    case 'singbox-json': {
      const rule = {};
      if (domainItems.length > 0) rule.domain_suffix = domainItems.map((d) => d.value);
      if (cidrItems.length > 0) rule.ip_cidr = cidrItems.map((c) => c.value);
      const payload = {
        version: 2,
        rules: Object.keys(rule).length > 0 ? [rule] : []
      };
      return {
        files: [{
          filename: 'singbox-ruleset.json',
          content: JSON.stringify(payload, null, 2)
        }],
        ext: 'json'
      };
    }

    case 'pac-proxy': {
      const proxyAddr = (gateway && gateway !== '0.0.0.0') ? gateway.trim() : 'SOCKS5 127.0.0.1:1080';
      const domainsJson = JSON.stringify(domainItems.map((d) => d.value), null, 2);
      const content = `// RouteGen PAC (Proxy Auto-Config)\nvar PROXY = "${proxyAddr}";\nvar DOMAINS = ${domainsJson};\n\nfunction FindProxyForURL(url, host) {\n  host = host.toLowerCase();\n  for (var i = 0; i < DOMAINS.length; i++) {\n    var d = DOMAINS[i];\n    if (host === d || host.endsWith("." + d)) {\n      return PROXY;\n    }\n  }\n  return "DIRECT";\n}`;
      return {
        files: [{ filename: 'routes.pac', content }],
        ext: 'pac'
      };
    }

    case 'plain-cidr': {
      return {
        files: [{
          filename: 'ip-cidr-list.txt',
          content: cidrItems.map((i) => i.value).join('\n')
        }],
        ext: 'txt'
      };
    }

    case 'plain-domains': {
      return {
        files: [{
          filename: 'domains-list.txt',
          content: domainItems.map((i) => i.value).join('\n')
        }],
        ext: 'txt'
      };
    }

    default:
      return { files: [{ filename: 'routes.txt', content: '' }], ext: 'txt' };
  }
}

window.RouteGenerators = {
  prefixToMask,
  maskToPrefix,
  collectEntries,
  generateOutput
};
