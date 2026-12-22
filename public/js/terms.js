// Begriffe und Eigenheiten je Haushaltsform (Familie, Pärchen, WG, Single).

export const MODES = {
  familie: {
    icon: '👨‍👩‍👧',
    title: 'Familie',
    text: 'Eltern mit eigenem Login, Kinder als Profile – sie sammeln Sterne für erledigte Aufgaben.',
    placeholder: 'z. B. Familie Berger',
    group: 'Familie',
    invite: 'Elternteil einladen',
    inviteText: 'Schick diesen Link an deine:n Partner:in. Kinder brauchen keinen Link – leg sie unten als Profil an.',
    remove: 'Entfernen',
    choresTab: 'Aufgaben',
    points: 'Sterne',
    pointIcon: '⭐',
    welcome: 'Plant euren Familienalltag gemeinsam.',
    starter: 'Spülmaschine ausräumen, Zimmer aufräumen (Kinder), Tisch decken (Kinder), Wäsche, Bad putzen, Müll'
  },
  paar: {
    icon: '💑',
    title: 'Pärchen',
    text: 'Zu zweit den Alltag organisieren und Ausgaben fair teilen.',
    placeholder: 'z. B. Unser Zuhause',
    group: 'Ihr zwei',
    invite: 'Partner:in einladen',
    inviteText: 'Schick diesen Link an deine:n Partner:in. Er gilt 7 Tage und nur einmal.',
    remove: 'Entfernen',
    choresTab: 'Putzplan',
    points: 'Punkte',
    pointIcon: '+',
    welcome: 'Euer gemeinsames Zuhause, gut organisiert.',
    starter: 'Bad putzen, Staubsaugen, Wäsche waschen, Müll rausbringen, Betten beziehen'
  },
  wg: {
    icon: '🏠',
    title: 'WG',
    text: 'Putzplan reihum, gemeinsame Kasse und eine Pinnwand für alle.',
    placeholder: 'z. B. WG Lindenstraße',
    group: 'Mitbewohner',
    invite: 'Mitbewohner einladen',
    inviteText: 'Schick diesen Link an die Person, die einziehen soll. Er gilt 7 Tage und nur einmal.',
    remove: 'Zieht aus',
    choresTab: 'Putzplan',
    points: 'Punkte',
    pointIcon: '+',
    welcome: 'Zusammen wohnen, ohne Zettelwirtschaft.',
    starter: 'Bad putzen, Küche wischen, Müll rausbringen, Staubsaugen, Altglas'
  },
  single: {
    icon: '🙋',
    title: 'Single',
    text: 'Deine Aufgaben, Einkäufe, dein Essensplan und deine Ausgaben im Blick.',
    placeholder: 'z. B. Mein Zuhause',
    group: 'Ich',
    invite: null,
    inviteText: '',
    remove: 'Entfernen',
    choresTab: 'Aufgaben',
    points: 'Punkte',
    pointIcon: '+',
    welcome: 'Dein Zuhause, aufgeräumt.',
    starter: 'Bad putzen, Staubsaugen, Wäsche waschen, Pflanzen gießen, Kühlschrank ausmisten'
  }
};

export const SLOT_LABELS = { breakfast: 'Frühstück', lunch: 'Mittagessen', dinner: 'Abendessen' };

/** Begriffe für die aktuelle Haushaltsform. */
export const termsFor = (mode) => MODES[mode] || MODES.wg;
