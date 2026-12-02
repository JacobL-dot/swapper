// UI strings. The app picks the language of the operating system; English is the fallback.
// To add a language, copy the `en` block and translate it.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SwapperI18n = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const S = {
    en: {
      heroTitle: 'Remote access',
      heroText: 'Connect to another computer, control it and move files between the two. Windows, macOS and Linux.',
      thisComputer: 'This computer', shareTitle: 'Share this screen', shareToggle: 'Allow remote access',
      hostOff: 'Turn on sharing and enter the address and code shown here on the other computer. You approve every connection.',
      address: 'Address', code: 'Code', copy: 'Copy', newCode: 'New code', otherAddresses: 'Other addresses: {list}',
      noNetwork: 'no network', waiting: 'Waiting for a connection…', connectedTo: 'Connected: {name} ({ip})', disconnect: 'Disconnect',
      otherComputer: 'Another computer', connectTitle: 'Connect', connect: 'Connect', waitingApproval: 'Waiting for approval…',
      footer: 'Works on your local network. For access over the internet, link both computers with a VPN such as Tailscale and use its address.',
      connecting: 'connecting…', waitingVideo: 'Waiting for the picture…', dropHint: 'Drop files here to upload them to the remote folder',
      files: 'Files', fullscreen: 'Full screen', screen: 'Screen', screenN: 'Screen {n} · {w}×{h}',
      copyRight: 'Copy →', copyLeft: '← Copy', moveRight: 'Move →', moveLeft: '← Move', close: 'Close',
      up: 'Up one level', home: 'Home', refresh: 'Refresh', newFolder: 'New folder', trash: 'Move to trash',
      drives: 'Drives', emptyFolder: 'Empty folder', localPane: 'This computer', remotePane: 'Remote',
      queued: 'waiting…', done: 'done ✓', error: 'error', copyPrefix: 'Copy: ', movePrefix: 'Move: ',
      cancel: 'Cancel', ok: 'OK', copied: 'Copied',
      ended: 'The connection was closed.', lost: 'The connection was lost.',
      enterAddrCode: 'Enter the address and the six-digit code.', noReply: 'The other computer did not respond in time.',
      invalidAddr: 'Invalid address.', cannotReach: 'Could not reach {addr}. Is sharing turned on there and are you on the same network?',
      captureFailed: 'Could not capture the screen: {msg}', selectItems: 'Select the files or folders you want to transfer.',
      openTarget: 'Open a folder on the target side.', openFolderFirst: 'Open a folder first.',
      confirmTrash: 'Move to trash: {what}?', nItems: '{n} items', dropRight: 'Drop files from this computer into the right panel.',
      filesNotReady: 'The file channel is not ready yet.',
      portInUse: 'Port {port} is already used by another application.', alreadyControlled: 'Someone is already controlling this computer.',
      wrongCode: 'Wrong code.', rejected: 'The connection was declined.', unknownComputer: 'Unknown computer',
      allowTitle: 'Allow a connection from “{name}”?',
      allowDetail: 'Address {ip}. They will see your screen, be able to control it and work with your files.',
      allow: 'Allow', deny: 'Decline', notifyControl: '{name} is now controlling this computer.',
      transferCancelled: 'The transfer was cancelled.', unknownOp: 'Unknown operation',
    },
    cs: {
      heroTitle: 'Vzdálený přístup',
      heroText: 'Připoj se k jinému počítači, ovládej ho a přesouvej soubory mezi nimi. Windows, macOS i Linux.',
      thisComputer: 'Tento počítač', shareTitle: 'Sdílet tuto obrazovku', shareToggle: 'Povolit vzdálený přístup',
      hostOff: 'Zapni sdílení a na druhém počítači zadej adresu a kód, které se tu objeví. Každé připojení potvrzuješ.',
      address: 'Adresa', code: 'Kód', copy: 'Kopírovat', newCode: 'Nový kód', otherAddresses: 'Další adresy: {list}',
      noNetwork: 'žádná síť', waiting: 'Čeká na připojení…', connectedTo: 'Připojen: {name} ({ip})', disconnect: 'Odpojit',
      otherComputer: 'Jiný počítač', connectTitle: 'Připojit se', connect: 'Připojit', waitingApproval: 'Čekám na potvrzení…',
      footer: 'Funguje v místní síti. Na dálku přes internet propoj oba počítače VPN (např. Tailscale) a použij její adresu.',
      connecting: 'navazuji spojení…', waitingVideo: 'Čekám na obraz…', dropHint: 'Pusť soubory sem a nahrají se do vzdálené složky',
      files: 'Soubory', fullscreen: 'Celá obrazovka', screen: 'Obrazovka', screenN: 'Obrazovka {n} · {w}×{h}',
      copyRight: 'Kopírovat →', copyLeft: '← Kopírovat', moveRight: 'Přesunout →', moveLeft: '← Přesunout', close: 'Zavřít',
      up: 'O úroveň výš', home: 'Domů', refresh: 'Obnovit', newFolder: 'Nová složka', trash: 'Do koše',
      drives: 'Jednotky', emptyFolder: 'Prázdná složka', localPane: 'Tento počítač', remotePane: 'Vzdálený',
      queued: 'čeká…', done: 'hotovo ✓', error: 'chyba', copyPrefix: 'Kopie: ', movePrefix: 'Přesun: ',
      cancel: 'Zrušit', ok: 'OK', copied: 'Zkopírováno',
      ended: 'Spojení bylo ukončeno.', lost: 'Spojení se přerušilo.',
      enterAddrCode: 'Zadej adresu a šestimístný kód.', noReply: 'Druhý počítač neodpověděl včas.',
      invalidAddr: 'Neplatná adresa.', cannotReach: 'Nepodařilo se spojit s {addr}. Je na něm zapnuté sdílení a jste ve stejné síti?',
      captureFailed: 'Nepodařilo se zachytit obrazovku: {msg}', selectItems: 'Vyber soubory nebo složky, které chceš přenést.',
      openTarget: 'Na cílové straně otevři složku.', openFolderFirst: 'Nejdřív otevři nějakou složku.',
      confirmTrash: 'Přesunout do koše: {what}?', nItems: '{n} položek', dropRight: 'Soubory z tohoto počítače pusť do pravého panelu.',
      filesNotReady: 'Kanál pro soubory ještě není připravený.',
      portInUse: 'Port {port} už používá jiná aplikace.', alreadyControlled: 'Tento počítač už někdo ovládá.',
      wrongCode: 'Špatný kód.', rejected: 'Připojení bylo odmítnuto.', unknownComputer: 'Neznámý počítač',
      allowTitle: 'Povolit připojení z počítače „{name}“?',
      allowDetail: 'Adresa {ip}. Druhá strana uvidí tvoji obrazovku, bude ji moct ovládat a pracovat se soubory.',
      allow: 'Povolit', deny: 'Odmítnout', notifyControl: '{name} teď ovládá tento počítač.',
      transferCancelled: 'Přenos byl zrušen.', unknownOp: 'Neznámá operace',
    },
    sk: {
      heroTitle: 'Vzdialený prístup',
      heroText: 'Pripoj sa k inému počítaču, ovládaj ho a presúvaj súbory medzi nimi. Windows, macOS aj Linux.',
      thisComputer: 'Tento počítač', shareTitle: 'Zdieľať túto obrazovku', shareToggle: 'Povoliť vzdialený prístup',
      hostOff: 'Zapni zdieľanie a na druhom počítači zadaj adresu a kód, ktoré sa tu zobrazia. Každé pripojenie potvrdzuješ.',
      address: 'Adresa', code: 'Kód', copy: 'Kopírovať', newCode: 'Nový kód', otherAddresses: 'Ďalšie adresy: {list}',
      noNetwork: 'žiadna sieť', waiting: 'Čaká sa na pripojenie…', connectedTo: 'Pripojený: {name} ({ip})', disconnect: 'Odpojiť',
      otherComputer: 'Iný počítač', connectTitle: 'Pripojiť sa', connect: 'Pripojiť', waitingApproval: 'Čakám na potvrdenie…',
      footer: 'Funguje v miestnej sieti. Na diaľku cez internet prepoj oba počítače VPN (napr. Tailscale) a použi jej adresu.',
      connecting: 'nadväzujem spojenie…', waitingVideo: 'Čakám na obraz…', dropHint: 'Pusti súbory sem a nahrajú sa do vzdialeného priečinka',
      files: 'Súbory', fullscreen: 'Celá obrazovka', screen: 'Obrazovka', screenN: 'Obrazovka {n} · {w}×{h}',
      copyRight: 'Kopírovať →', copyLeft: '← Kopírovať', moveRight: 'Presunúť →', moveLeft: '← Presunúť', close: 'Zavrieť',
      up: 'O úroveň vyššie', home: 'Domov', refresh: 'Obnoviť', newFolder: 'Nový priečinok', trash: 'Do koša',
      drives: 'Jednotky', emptyFolder: 'Prázdny priečinok', localPane: 'Tento počítač', remotePane: 'Vzdialený',
      queued: 'čaká…', done: 'hotovo ✓', error: 'chyba', copyPrefix: 'Kópia: ', movePrefix: 'Presun: ',
      cancel: 'Zrušiť', ok: 'OK', copied: 'Skopírované',
      ended: 'Spojenie bolo ukončené.', lost: 'Spojenie sa prerušilo.',
      enterAddrCode: 'Zadaj adresu a šesťmiestny kód.', noReply: 'Druhý počítač neodpovedal včas.',
      invalidAddr: 'Neplatná adresa.', cannotReach: 'Nepodarilo sa spojiť s {addr}. Je na ňom zapnuté zdieľanie a ste v rovnakej sieti?',
      captureFailed: 'Nepodarilo sa zachytiť obrazovku: {msg}', selectItems: 'Vyber súbory alebo priečinky, ktoré chceš preniesť.',
      openTarget: 'Na cieľovej strane otvor priečinok.', openFolderFirst: 'Najprv otvor nejaký priečinok.',
      confirmTrash: 'Presunúť do koša: {what}?', nItems: '{n} položiek', dropRight: 'Súbory z tohto počítača pusti do pravého panela.',
      filesNotReady: 'Kanál pre súbory ešte nie je pripravený.',
      portInUse: 'Port {port} už používa iná aplikácia.', alreadyControlled: 'Tento počítač už niekto ovláda.',
      wrongCode: 'Nesprávny kód.', rejected: 'Pripojenie bolo odmietnuté.', unknownComputer: 'Neznámy počítač',
      allowTitle: 'Povoliť pripojenie z počítača „{name}“?',
      allowDetail: 'Adresa {ip}. Druhá strana uvidí tvoju obrazovku, bude ju môcť ovládať a pracovať so súbormi.',
      allow: 'Povoliť', deny: 'Odmietnuť', notifyControl: '{name} teraz ovláda tento počítač.',
      transferCancelled: 'Prenos bol zrušený.', unknownOp: 'Neznáma operácia',
    },
    de: {
      heroTitle: 'Fernzugriff',
      heroText: 'Verbinde dich mit einem anderen Computer, steuere ihn und verschiebe Dateien zwischen beiden. Windows, macOS und Linux.',
      thisComputer: 'Dieser Computer', shareTitle: 'Diesen Bildschirm freigeben', shareToggle: 'Fernzugriff erlauben',
      hostOff: 'Schalte die Freigabe ein und gib die hier angezeigte Adresse und den Code am anderen Computer ein. Jede Verbindung bestätigst du.',
      address: 'Adresse', code: 'Code', copy: 'Kopieren', newCode: 'Neuer Code', otherAddresses: 'Weitere Adressen: {list}',
      noNetwork: 'kein Netzwerk', waiting: 'Warte auf Verbindung…', connectedTo: 'Verbunden: {name} ({ip})', disconnect: 'Trennen',
      otherComputer: 'Anderer Computer', connectTitle: 'Verbinden', connect: 'Verbinden', waitingApproval: 'Warte auf Bestätigung…',
      footer: 'Funktioniert im lokalen Netzwerk. Für den Zugriff über das Internet verbinde beide Computer per VPN (z. B. Tailscale) und nutze deren Adresse.',
      connecting: 'Verbindung wird aufgebaut…', waitingVideo: 'Warte auf das Bild…', dropHint: 'Dateien hier ablegen, um sie in den entfernten Ordner hochzuladen',
      files: 'Dateien', fullscreen: 'Vollbild', screen: 'Bildschirm', screenN: 'Bildschirm {n} · {w}×{h}',
      copyRight: 'Kopieren →', copyLeft: '← Kopieren', moveRight: 'Verschieben →', moveLeft: '← Verschieben', close: 'Schließen',
      up: 'Eine Ebene höher', home: 'Start', refresh: 'Aktualisieren', newFolder: 'Neuer Ordner', trash: 'In den Papierkorb',
      drives: 'Laufwerke', emptyFolder: 'Leerer Ordner', localPane: 'Dieser Computer', remotePane: 'Entfernt',
      queued: 'wartet…', done: 'fertig ✓', error: 'Fehler', copyPrefix: 'Kopie: ', movePrefix: 'Verschieben: ',
      cancel: 'Abbrechen', ok: 'OK', copied: 'Kopiert',
      ended: 'Die Verbindung wurde beendet.', lost: 'Die Verbindung wurde unterbrochen.',
      enterAddrCode: 'Gib die Adresse und den sechsstelligen Code ein.', noReply: 'Der andere Computer hat nicht rechtzeitig geantwortet.',
      invalidAddr: 'Ungültige Adresse.', cannotReach: '{addr} ist nicht erreichbar. Ist dort die Freigabe aktiv und seid ihr im selben Netzwerk?',
      captureFailed: 'Bildschirm konnte nicht aufgenommen werden: {msg}', selectItems: 'Wähle die Dateien oder Ordner aus, die du übertragen möchtest.',
      openTarget: 'Öffne auf der Zielseite einen Ordner.', openFolderFirst: 'Öffne zuerst einen Ordner.',
      confirmTrash: 'In den Papierkorb verschieben: {what}?', nItems: '{n} Elemente', dropRight: 'Lege Dateien von diesem Computer im rechten Bereich ab.',
      filesNotReady: 'Der Dateikanal ist noch nicht bereit.',
      portInUse: 'Port {port} wird bereits von einer anderen Anwendung verwendet.', alreadyControlled: 'Dieser Computer wird bereits ferngesteuert.',
      wrongCode: 'Falscher Code.', rejected: 'Die Verbindung wurde abgelehnt.', unknownComputer: 'Unbekannter Computer',
      allowTitle: 'Verbindung von „{name}“ erlauben?',
      allowDetail: 'Adresse {ip}. Die Gegenseite sieht deinen Bildschirm, kann ihn steuern und mit deinen Dateien arbeiten.',
      allow: 'Erlauben', deny: 'Ablehnen', notifyControl: '{name} steuert jetzt diesen Computer.',
      transferCancelled: 'Die Übertragung wurde abgebrochen.', unknownOp: 'Unbekannter Vorgang',
    },
  };

  function pick(locales) {
    for (const l of locales || []) {
      const base = String(l || '').toLowerCase().split(/[-_]/)[0];
      if (S[base]) return base;
    }
    return 'en';
  }

  function make(lang) {
    const dict = S[lang] || S.en;
    return (key, vars) => String(dict[key] ?? S.en[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => (vars && vars[k] != null ? vars[k] : ''));
  }

  return { strings: S, pick, make };
});
