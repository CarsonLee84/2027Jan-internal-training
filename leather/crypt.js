// 填答在瀏覽器先加密再送出。這裡只有公鑰（可公開）；解開用的私鑰只在統計頁的專屬網址裡。
window.LCRYPT = (() => {
  const PUB = { kty: 'EC', crv: 'P-256', x: 'JeJRXSpjPw18qxUCaiRVBue7ZbsUOh96dqpxUessGdo', y: '0unAniQXoxtJIrUbDPEq1QNCgSVgAOdfcYk_jIpGhZ0' }, EC = { name: 'ECDH', namedCurve: 'P-256' }, S = crypto.subtle;
  const b64 = u => btoa(String.fromCharCode(...u)), un = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const hex = async s => [...new Uint8Array(await S.digest('SHA-256', new TextEncoder().encode(s)))].map(x => x.toString(16).padStart(2, '0')).join('');
  const aes = (priv, pub, use) => S.deriveKey({ name: 'ECDH', public: pub }, priv, { name: 'AES-GCM', length: 256 }, false, [use]);
  return {
    idOf: name => hex('leather-2027:' + name.toLowerCase()),
    adjKey: d => hex('adj:' + d),
    async seal(o) {
      const eph = await S.generateKey(EC, true, ['deriveKey']), iv = crypto.getRandomValues(new Uint8Array(12));
      const key = await aes(eph.privateKey, await S.importKey('jwk', PUB, EC, false, []), 'encrypt');
      const ct = new Uint8Array(await S.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(o))));
      return b64(new Uint8Array([...new Uint8Array(await S.exportKey('raw', eph.publicKey)), ...iv, ...ct]));
    },
    async opener(d) {
      const priv = await S.importKey('jwk', { ...PUB, d }, EC, false, ['deriveKey']);
      return async e => { const u = un(e), key = await aes(priv, await S.importKey('raw', u.slice(0, 65), EC, false, []), 'decrypt'); return JSON.parse(new TextDecoder().decode(await S.decrypt({ name: 'AES-GCM', iv: u.slice(65, 77) }, key, u.slice(77)))); };
    }
  };
})();
