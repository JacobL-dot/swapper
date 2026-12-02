# Swapper

Vzdálená plocha a přenos souborů mezi počítači. Windows, macOS a Linux.

- **Vidíš a ovládáš** obrazovku druhého počítače (myš, klávesnice, kolečko, více monitorů).
- **Soubory** přesouváš a kopíruješ oběma směry ve dvoupanelovém správci, včetně celých složek. Soubory můžeš i přetáhnout z plochy rovnou na vzdálenou obrazovku.
- **Bezpečnost:** připojení chce šestimístný kód a druhá strana ho musí ještě potvrdit. Obraz, ovládání i soubory jdou šifrovaně (WebRTC/DTLS). Po 5 špatných kódech se kód sám změní.
- **Jazyk** se bere ze systému: čeština, slovenština, angličtina, němčina (jinak angličtina). Instalátor pro Windows taky.
- **Vzhled** sleduje světlý/tmavý režim systému.

## Jak to použít

1. Na počítači, ke kterému se chceš připojit, otevři Swapper a zapni **Sdílet tuto obrazovku**. Ukáže se adresa a kód.
2. Na svém počítači zadej v části **Připojit se** tu adresu a kód.
3. Na sdíleném počítači klikni na **Povolit**.
4. Nahoře se objeví lišta: přepnutí monitoru, **Soubory**, celá obrazovka, **Odpojit**. Lišta se schová, vyjede po najetí myší k hornímu okraji.

Funguje v místní síti (port **47800**, Windows se při prvním zapnutí sdílení zeptá na firewall: povol). Přes internet propoj oba počítače VPN, třeba [Tailscale](https://tailscale.com), a zadávej její adresu (100.x.x.x).

## Instalace

| Systém | Soubor |
|---|---|
| Windows | `Swapper-Setup-1.0.0.exe` (instaluje se jen pro tebe, nepotřebuje admina) |
| Linux | `Swapper-1.0.0.AppImage` (`chmod +x` a spustit; ovládání vyžaduje X11 session, ne Wayland) |
| macOS | sestav ze zdrojáků na Macu: `npm install && npm run dist:mac` |

Windows SmartScreen může ukázat varování, protože aplikace není podepsaná certifikátem: **Další informace → Přesto spustit**.

**macOS** při prvním sdílení požádá o oprávnění *Nahrávání obrazovky* a *Zpřístupnění* (Nastavení systému → Soukromí a zabezpečení). Bez nich jde vidět, ale ne ovládat.

## Vývoj

```
npm install
npm start          # spustí aplikaci
npm test           # testy pomocných funkcí
npm run dist:win   # Windows zip + instalátor (potřebuje makensis)
npm run dist:mac   # na Macu
npm run dist:linux
```

Struktura: `main.js` (okno, server pro připojení, vkládání myši/kláves, soubory), `preload.js` (bezpečný most), `renderer/` (rozhraní), `lib/shared.js` (klávesy, přenosový formát), `lib/i18n.js` (překlady – nový jazyk = zkopírovat blok `en`).

## Známá omezení

- Kombinace, které si bere systém (Ctrl+Alt+Del, Alt+Tab, klávesa Windows v některých případech), se na druhý počítač nepošlou.
- Na Linuxu se české znaky píšou přes `xdotool`, pokud je nainstalovaný (`sudo apt install xdotool`), jinak nemusí projít znaky jako ě, š.
- Jedno připojení najednou. Zvuk se nepřenáší.
