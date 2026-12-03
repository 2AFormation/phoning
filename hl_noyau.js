// 2A Travail – noyau du hors ligne : texte haché d'un élément (identique à emargement.canon_element côté serveur)
(function (g) {
  async function sha256(txt) {
    const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(txt));
    return Array.from(new Uint8Array(b)).map(x => x.toString(16).padStart(2, '0')).join('');
  }
  const v = x => (x === null || x === undefined) ? '' : String(x);
  async function canon(e) {
    const d = e.d || {}; let o = '';
    if (e.sorte === 'ouverture') o = '';
    else if (e.sorte === 'signature') o = v(d.stagiaire) + ',' + await sha256(v(d.image));
    else if (e.sorte === 'cas') o = [d.cas, d.stagiaire, d.type, d.heure, d.motif, d.texte].map(v).join(',');
    else if (e.sorte === 'cas_annule') o = v(d.cas);
    else if (e.sorte === 'cloture') {
      for (const x of (d.observations || [])) o += v(x.stagiaire_id) + ',' + v(x.type) + ',' + v(x.heure) + ';';
      let s = ''; for (const x of (d.signatures || [])) s += v(x.cle) + ',' + await sha256(v(x.image)) + ';';
      o += '#' + s;
    } else o = '?';
    return ['2A-HL-1', e.prec, e.id, String(e.rang), e.sorte, e.dj, e.fait_le, String(e.ecart_ms), o].join('|');
  }
  async function empreinte(e) { return sha256(await canon(e)); }
  g.HL = { sha256, canon, empreinte, genese: ap => sha256('2A|hors_ligne|' + ap) };
})(typeof window !== 'undefined' ? window : globalThis);
