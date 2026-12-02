# Swapper

Vzdálená plocha a přenos souborů mezi počítači. Windows, macOS a Linux.

- **Vidíš a ovládáš** obrazovku druhého počítače (myš, klávesnice, kolečko, více monitorů).
- **Soubory** přesouváš a kopíruješ oběma směry ve dvoupanelovém správci, včetně celých složek. Soubory můžeš i přetáhnout z plochy rovnou na vzdálenou obrazovku.
- **Bezpečnost:** připojení chce šestimístný kód a druhá strana ho musí ještě potvrdit. Obraz, ovládání i soubory jdou šifrovaně (WebRTC/DTLS). Po 5 špatných kódech se kód sám změní.
- **Jazyk** se bere ze systému: čeština, slovenština, angličtina, němčina (jinak angličtina). Instalátor pro Windows taky.
- **Vzhled** sleduje světlý/tmavý režim systému.
- **Zapamatovaná zařízení (1.1):** po prvním povolení se počítač spáruje a příště se připojí sám, bez kódu a bez potvrzování. Spárování jde kdykoli zrušit (**Zapomenout**).
- **Víc relací najednou (1.1):** připojení zůstávají otevřená, mezi nimi přepínáš záložkami v liště nebo malým **widgetem** v rohu obrazovky. Neaktivní relace neposílají obraz, takže nezatěžují síť.
- **Rozlišení a snímky (1.1):** v liště zvolíš Auto (max. 2560 px), Původní, 1080p nebo 720p. Obraz se vždy vejde celý do okna. Snímkovou frekvenci volíš 30 až 300 fps; skutečné maximum dává obnovovací frekvence monitoru sdíleného počítače.
- **Nižší odezva (1.1):** 60 snímků/s, hardwarový H.264 kodek (jinak VP8), pohyb myši jde zvlášť bez zdržování, minimální vyrovnávací paměť.
- **V této síti (1.5):** Swapper sám najde počítače v místní síti, které mají zapnuté sdílení (UDP port 47809). Hvězdičkou si je dáš do oblíbených, tužkou přejmenuješ.
- **Když obraz nepřijde (1.5):** místo nekonečného čekání ukáže důvod (firewall/VPN, chybějící oprávnění k nahrávání obrazovky).
- **Aktualizace (1.4):** vpravo nahoře je číslo verze. Swapper sám kontroluje novou verzi (při spuštění a každých 6 hodin); když existuje, tlačítko zmodrá a jedním kliknutím se stáhne a nainstaluje. Na Macu s Apple Silicon od 1.6 taky: stáhne balíček z GitHub Release, zkontroluje podpis a verzi, po zavření vymění aplikaci a spustí novou. Na Linuxu a Intel Macu otevře stránku projektu. Tlačítko zmodrá, až je balíček pro tvůj systém nahraný.
- **Widget (1.3):** malý panel v pravém horním rohu obrazovky, nad všemi okny (i nad celou obrazovkou). Ukazuje otevřená spojení i uložené počítače: jedno kliknutí přepne, nebo se rovnou připojí. Jde přetáhnout jinam, šipka ho vrátí do rohu, špendlík ho drží nahoře. Zapíná se v liště nebo v ikoně v oznamovací oblasti.
- **Schránka (1.2):** text zkopírovaný na jednom počítači vložíš Ctrl+V na druhém, oběma směry. Soubory zkopírované u sebe (Ctrl+C v Průzkumníku/Finderu) vložíš Ctrl+V do vzdálené obrazovky a nakopírují se do vzdálené složky. Ve správci **Soubory** funguje Ctrl+C / Ctrl+X v jednom panelu a Ctrl+V v druhém.
- **Zvuk (1.2):** zvuk sdíleného počítače hraje u tebe (sdílený Windows nebo macOS 13+; z Linuxu zvuk nejde). Hraje jen aktuálně zobrazená relace.
- **Na pozadí (1.1):** sdílení se po spuštění zapne samo, aplikace se při zavření schová do lišty, volitelně se spouští s počítačem.

## Jak to použít

1. Na počítači, ke kterému se chceš připojit, otevři Swapper a zapni **Sdílet tuto obrazovku**. Ukáže se adresa a kód.
2. Na svém počítači zadej v části **Připojit se** tu adresu a kód.
3. Na sdíleném počítači klikni na **Povolit**.
   Nech zaškrtnuté **Zapamatovat** a příště už nic z toho nebude potřeba.
4. Nahoře se objeví lišta: záložky relací, monitor, rozlišení, **Soubory**, celá obrazovka, widget, **Odpojit**. Lišta se schová, vyjede po najetí myší k hornímu okraji. Logo vlevo tě vrátí na úvod, kde se připojíš k dalšímu počítači.

Funguje v místní síti (port **47800**; na Windows si Swapper při prvním zapnutí sdílení jednou řekne o oprávnění správce, aby povolil firewall pro všechny typy sítí). Přes internet propoj oba počítače VPN, třeba [Tailscale](https://tailscale.com), a zadávej její adresu (100.x.x.x).

## Instalace

| Systém | Soubor |
|---|---|
| Windows | [`Swapper-Setup-1.5.0.exe`](download/Swapper-Setup-1.5.0.exe) (instaluje se jen pro tebe, nepotřebuje admina) |
| Linux | `Swapper-1.5.0.AppImage` (`chmod +x` a spustit; ovládání vyžaduje X11 session, ne Wayland) |
| macOS (Apple Silicon) | `Swapper-1.6.0-mac-arm64.zip` z [Releases](https://github.com/JacobL-dot/swapper/releases): rozbalit, přetáhnout do Aplikací. Aplikace není ověřená Applem, první spuštění povol v Nastavení systému → Soukromí a zabezpečení → **Přesto otevřít**. Další verze už tlačítkem aktualizace. |

Windows SmartScreen může ukázat varování, protože aplikace není podepsaná certifikátem: **Další informace → Přesto spustit**.

**macOS** při prvním sdílení požádá o oprávnění *Nahrávání obrazovky* a *Zpřístupnění* (Nastavení systému → Soukromí a zabezpečení). Bez nich jde vidět, ale ne ovládat.

## Vývoj

```
npm install
npm start          # spustí aplikaci
npm test           # testy pomocných funkcí
npm run dist:win   # Windows zip + instalátor (potřebuje makensis)
npm run dist:mac   # na Macu: dist/Swapper-<verze>-mac-arm64.zip pro tlačítko aktualizace
npm run dist:linux
```

Vydání verze: zvednout `version` v `package.json` (a `-DVERSION` v `dist:win`), dát instalátor pro Windows do `download/` a balíček pro Mac nahrát na Mac: `gh release create v<verze> dist/Swapper-<verze>-mac-arm64.zip`. Každý systém uvidí aktualizaci, až je jeho balíček venku.

Struktura: `main.js` (okno, server pro připojení, vkládání myši/kláves, soubory), `preload.js` (bezpečný most), `renderer/` (rozhraní), `lib/shared.js` (klávesy, přenosový formát), `lib/i18n.js` (překlady – nový jazyk = zkopírovat blok `en`).

## Známá omezení

- Kombinace, které si bere systém (Ctrl+Alt+Del, Alt+Tab, klávesa Windows v některých případech), se na druhý počítač nepošlou.
- Na Linuxu se české znaky píšou přes `xdotool`, pokud je nainstalovaný (`sudo apt install xdotool`), jinak nemusí projít znaky jako ě, š.
- Sdílený počítač přijímá jedno připojení najednou.
- Soubory zkopírované na vzdáleném počítači nejde vložit Ctrl+V do svého Průzkumníku; na to slouží správce **Soubory**. Na Macu se přes Ctrl+V přenese jen první ze zkopírovaných souborů.
- Zvuk ze sdíleného Linuxu se nepřenáší.
- Párování z 1.1 vyžaduje verzi 1.1 na obou počítačích.
