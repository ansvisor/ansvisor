/**
 * The words of a bot error action's task (from-bot-errors.js), in the
 * brand's language, as every task is (tasks/language.js). `{page}`, `{bots}`,
 * `{status}` and `{count}` are filled in; `types` names the kind of bot.
 */

import { taskLocale } from './tasks/language.js';

/** One entry per kind of error (00704): blocked, missing, server. */
export const BOT_ERROR_COPY = Object.freeze({
  en: {
    title: {
      blocked: 'Let {bots} read {page}',
      missing: 'Redirect {page} to a live page',
      server: 'Fix the server error on {page}',
    },
    why: 'Error {status} for {bots}. Failed requests: {count}. A bot that gets an error leaves without your page.',
    how: {
      blocked: [
        'Find the firewall or bot-protection rule that stops {bots}.',
        'Allow the bot by its name and its published addresses, so copies stay out.',
      ],
      missing: [
        'Find the live page closest to {page}, or bring the page back.',
        'Add a permanent redirect (301) from {page} to it.',
      ],
      server: [
        'Look in your server or host logs for errors on {page}.',
        'Fix the cause, then open the page without logging in.',
      ],
    },
    doneWhen:
      'A bot of the same type ({type}) reads {page} again. Checked from your AI bot requests.',
    types: { user: 'User fetch', search: 'Search index', training: 'Training' },
    role: 'Web developer',
  },
  tr: {
    title: {
      blocked: '{page} sayfasını şu botlara açın: {bots}',
      missing: '{page} adresini yayındaki bir sayfaya yönlendirin',
      server: '{page} sayfasındaki sunucu hatasını giderin',
    },
    why: '{bots} için {status} hatası. Başarısız istek sayısı: {count}. Hata alan bot sayfanızı okumadan ayrılır.',
    how: {
      blocked: [
        'Şu botları durduran güvenlik duvarı veya bot koruması kuralını bulun: {bots}.',
        'Taklitleri dışarıda tutmak için bota adı ve yayımlanan adresleriyle izin verin.',
      ],
      missing: [
        '{page} adresine en yakın yayındaki sayfayı bulun ya da sayfayı geri getirin.',
        '{page} adresinden o sayfaya kalıcı yönlendirme (301) ekleyin.',
      ],
      server: [
        'Sunucu veya barındırma kayıtlarında {page} için hatalara bakın.',
        'Nedeni giderin, sonra sayfayı oturum açmadan açın.',
      ],
    },
    doneWhen:
      'Aynı türden bir bot ({type}) {page} sayfasını yeniden okur. AI bot isteklerinizden kontrol edilir.',
    types: { user: 'Kullanıcı getirmesi', search: 'Arama dizini', training: 'Eğitim' },
    role: 'Web geliştirici',
  },
  de: {
    title: {
      blocked: '{page} für {bots} freigeben',
      missing: '{page} auf eine bestehende Seite weiterleiten',
      server: 'Serverfehler auf {page} beheben',
    },
    why: 'Fehler {status} für {bots}. Fehlgeschlagene Anfragen: {count}. Ein Bot, der einen Fehler erhält, geht ohne Ihre Seite.',
    how: {
      blocked: [
        'Die Firewall- oder Bot-Schutz-Regel finden, die {bots} stoppt.',
        'Den Bot anhand seines Namens und seiner veröffentlichten Adressen zulassen, damit Nachahmer draußen bleiben.',
      ],
      missing: [
        'Die bestehende Seite finden, die {page} am nächsten kommt, oder die Seite wiederherstellen.',
        'Eine dauerhafte Weiterleitung (301) von {page} dorthin einrichten.',
      ],
      server: [
        'In den Server- oder Hosting-Logs nach Fehlern auf {page} suchen.',
        'Die Ursache beheben und die Seite dann ohne Anmeldung öffnen.',
      ],
    },
    doneWhen:
      'Ein Bot desselben Typs ({type}) liest {page} wieder. Geprüft anhand Ihrer KI-Bot-Anfragen.',
    types: { user: 'Nutzerabruf', search: 'Suchindex', training: 'Training' },
    role: 'Webentwickler',
  },
  fr: {
    title: {
      blocked: 'Laisser {bots} lire {page}',
      missing: 'Rediriger {page} vers une page en ligne',
      server: 'Corriger l’erreur serveur sur {page}',
    },
    why: 'Erreur {status} pour {bots}. Requêtes en échec : {count}. Un bot qui reçoit une erreur repart sans votre page.',
    how: {
      blocked: [
        'Trouvez la règle de pare-feu ou de protection anti-bots qui arrête {bots}.',
        'Autorisez le bot par son nom et ses adresses publiées, afin d’écarter les imitations.',
      ],
      missing: [
        'Trouvez la page en ligne la plus proche de {page}, ou rétablissez la page.',
        'Ajoutez une redirection permanente (301) de {page} vers celle-ci.',
      ],
      server: [
        'Cherchez les erreurs sur {page} dans les journaux de votre serveur ou hébergeur.',
        'Corrigez la cause, puis ouvrez la page sans vous connecter.',
      ],
    },
    doneWhen:
      'Un bot du même type ({type}) lit à nouveau {page}. Vérifié à partir de vos requêtes de bots IA.',
    types: { user: 'Requête utilisateur', search: 'Index de recherche', training: 'Entraînement' },
    role: 'Développeur web',
  },
  es: {
    title: {
      blocked: 'Permitir que {bots} lea {page}',
      missing: 'Redirigir {page} a una página activa',
      server: 'Corregir el error del servidor en {page}',
    },
    why: 'Error {status} para {bots}. Peticiones fallidas: {count}. Un bot que recibe un error se va sin su página.',
    how: {
      blocked: [
        'Busque la regla del firewall o de protección contra bots que detiene a {bots}.',
        'Permita el bot por su nombre y sus direcciones publicadas, para dejar fuera las imitaciones.',
      ],
      missing: [
        'Busque la página activa más parecida a {page} o recupere la página.',
        'Añada una redirección permanente (301) de {page} a ella.',
      ],
      server: [
        'Busque errores en {page} en los registros de su servidor o alojamiento.',
        'Corrija la causa y abra la página sin iniciar sesión.',
      ],
    },
    doneWhen:
      'Un bot del mismo tipo ({type}) vuelve a leer {page}. Se comprueba con sus peticiones de bots de IA.',
    types: {
      user: 'Petición de usuario',
      search: 'Índice de búsqueda',
      training: 'Entrenamiento',
    },
    role: 'Desarrollador web',
  },
  it: {
    title: {
      blocked: 'Consentire a {bots} di leggere {page}',
      missing: 'Reindirizzare {page} a una pagina attiva',
      server: 'Correggere l’errore del server su {page}',
    },
    why: 'Errore {status} per {bots}. Richieste non riuscite: {count}. Un bot che riceve un errore se ne va senza la tua pagina.',
    how: {
      blocked: [
        'Trova la regola del firewall o della protezione dai bot che ferma {bots}.',
        'Consenti il bot in base al nome e agli indirizzi pubblicati, così le imitazioni restano fuori.',
      ],
      missing: [
        'Trova la pagina attiva più vicina a {page} oppure ripristina la pagina.',
        'Aggiungi un reindirizzamento permanente (301) da {page} a quella pagina.',
      ],
      server: [
        'Cerca gli errori su {page} nei log del server o dell’hosting.',
        'Correggi la causa, poi apri la pagina senza accedere.',
      ],
    },
    doneWhen:
      'Un bot dello stesso tipo ({type}) legge di nuovo {page}. Verificato dalle richieste dei bot IA.',
    types: { user: 'Recupero utente', search: 'Indice di ricerca', training: 'Addestramento' },
    role: 'Sviluppatore web',
  },
  nl: {
    title: {
      blocked: 'Laat {bots} {page} lezen',
      missing: 'Leid {page} om naar een bestaande pagina',
      server: 'Los de serverfout op {page} op',
    },
    why: 'Fout {status} voor {bots}. Mislukte verzoeken: {count}. Een bot die een fout krijgt, vertrekt zonder uw pagina.',
    how: {
      blocked: [
        'Zoek de firewall- of botbeveiligingsregel die {bots} tegenhoudt.',
        'Sta de bot toe op naam en gepubliceerde adressen, zodat imitaties buiten blijven.',
      ],
      missing: [
        'Zoek de bestaande pagina die het dichtst bij {page} ligt, of zet de pagina terug.',
        'Voeg een permanente omleiding (301) toe van {page} naar die pagina.',
      ],
      server: [
        'Zoek in de logs van uw server of host naar fouten op {page}.',
        'Los de oorzaak op en open de pagina daarna zonder in te loggen.',
      ],
    },
    doneWhen:
      'Een bot van hetzelfde type ({type}) leest {page} weer. Gecontroleerd via uw AI-botverzoeken.',
    types: { user: 'Gebruikersophaling', search: 'Zoekindex', training: 'Training' },
    role: 'Webontwikkelaar',
  },
  pl: {
    title: {
      blocked: 'Udostępnij {page} botom: {bots}',
      missing: 'Przekieruj {page} na działającą stronę',
      server: 'Napraw błąd serwera na {page}',
    },
    why: 'Błąd {status} dla: {bots}. Nieudane żądania: {count}. Bot, który dostaje błąd, odchodzi bez Twojej strony.',
    how: {
      blocked: [
        'Znajdź regułę zapory lub ochrony przed botami, która zatrzymuje: {bots}.',
        'Zezwól botowi na podstawie nazwy i opublikowanych adresów, aby podróbki nie miały dostępu.',
      ],
      missing: [
        'Znajdź działającą stronę najbliższą {page} albo przywróć stronę.',
        'Dodaj stałe przekierowanie (301) z {page} na tę stronę.',
      ],
      server: [
        'Sprawdź błędy na {page} w logach serwera lub hostingu.',
        'Usuń przyczynę, a potem otwórz stronę bez logowania.',
      ],
    },
    doneWhen:
      'Bot tego samego typu ({type}) ponownie odczyta {page}. Sprawdzane na podstawie żądań botów AI.',
    types: {
      user: 'Pobrania użytkowników',
      search: 'Indeks wyszukiwania',
      training: 'Treningowe',
    },
    role: 'Programista stron',
  },
  'pt-BR': {
    title: {
      blocked: 'Permitir que {bots} leia {page}',
      missing: 'Redirecionar {page} para uma página ativa',
      server: 'Corrigir o erro do servidor em {page}',
    },
    why: 'Erro {status} para {bots}. Solicitações com falha: {count}. Um bot que recebe um erro vai embora sem a sua página.',
    how: {
      blocked: [
        'Encontre a regra de firewall ou de proteção contra bots que barra {bots}.',
        'Permita o bot pelo nome e pelos endereços publicados, para manter imitações de fora.',
      ],
      missing: [
        'Encontre a página ativa mais próxima de {page} ou traga a página de volta.',
        'Adicione um redirecionamento permanente (301) de {page} para ela.',
      ],
      server: [
        'Procure erros em {page} nos logs do seu servidor ou hospedagem.',
        'Corrija a causa e abra a página sem fazer login.',
      ],
    },
    doneWhen:
      'Um bot do mesmo tipo ({type}) volta a ler {page}. Verificado pelas solicitações dos bots de IA.',
    types: { user: 'Busca do usuário', search: 'Índice de busca', training: 'Treinamento' },
    role: 'Desenvolvedor web',
  },
  ja: {
    title: {
      blocked: '{bots}が{page}を読めるようにする',
      missing: '{page}を公開中のページにリダイレクトする',
      server: '{page}のサーバーエラーを修正する',
    },
    why: '{bots}に{status}エラーが返されました。失敗したリクエスト数：{count}。エラーを受け取ったボットは、ページを読まずに離れます。',
    how: {
      blocked: [
        '{bots}を止めているファイアウォールまたはボット対策のルールを見つけます。',
        'なりすましを防ぐため、ボットの名前と公開されているアドレスで許可します。',
      ],
      missing: [
        '{page}に最も近い公開中のページを見つけるか、ページを復元します。',
        '{page}からそのページへの恒久的なリダイレクト（301）を追加します。',
      ],
      server: [
        'サーバーまたはホスティングのログで{page}のエラーを確認します。',
        '原因を修正し、ログインせずにページを開きます。',
      ],
    },
    doneWhen:
      '同じタイプのボット（{type}）が{page}を再び読み込むこと。AIボットのリクエストから確認します。',
    types: { user: 'ユーザー取得', search: '検索インデックス', training: 'トレーニング' },
    role: 'Web開発者',
  },
  ko: {
    title: {
      blocked: '{bots}에 {page} 읽기 허용',
      missing: '{page}에서 운영 중인 페이지로 리디렉션',
      server: '{page}의 서버 오류 해결',
    },
    why: '{bots}에 {status} 오류가 반환되었습니다. 실패한 요청 수: {count}. 오류를 받은 봇은 페이지를 읽지 못하고 떠납니다.',
    how: {
      blocked: [
        '{bots} 접근을 막는 방화벽 또는 봇 차단 규칙을 찾으세요.',
        '사칭 봇을 막을 수 있도록 봇의 이름과 공개된 주소를 기준으로 허용하세요.',
      ],
      missing: [
        '{page}에 가장 가까운 운영 중인 페이지를 찾거나 페이지를 복구하세요.',
        '{page}에서 해당 페이지로 영구 리디렉션(301)을 추가하세요.',
      ],
      server: [
        '서버 또는 호스팅 로그에서 {page} 오류를 확인하세요.',
        '원인을 해결한 다음 로그인하지 않고 페이지를 열어 보세요.',
      ],
    },
    doneWhen: '같은 유형의 봇({type})이 {page}을(를) 다시 읽습니다. AI 봇 요청으로 확인합니다.',
    types: { user: '사용자 요청', search: '검색 색인', training: '학습' },
    role: '웹 개발자',
  },
  'zh-CN': {
    title: {
      blocked: '允许 {bots} 读取 {page}',
      missing: '将 {page} 重定向到可用页面',
      server: '修复 {page} 的服务器错误',
    },
    why: '{bots} 收到 {status} 错误。失败请求数：{count}。收到错误的 Bot 会在未读取页面的情况下离开。',
    how: {
      blocked: [
        '找到拦截 {bots} 的防火墙或 Bot 防护规则。',
        '按 Bot 的名称及其公布的地址放行，以阻挡冒充者。',
      ],
      missing: [
        '找到与 {page} 最接近的可用页面，或恢复该页面。',
        '添加从 {page} 到该页面的永久重定向 (301)。',
      ],
      server: [
        '在服务器或托管日志中查看 {page} 的错误。',
        '解决原因，然后在未登录状态下打开页面。',
      ],
    },
    doneWhen: '同类型的 Bot（{type}）再次读取 {page}。根据您的 AI Bot 请求进行检查。',
    types: { user: '用户抓取', search: '搜索索引', training: '训练' },
    role: '网站开发人员',
  },
  ar: {
    title: {
      blocked: 'السماح لـ {bots} بقراءة {page}',
      missing: 'إعادة توجيه {page} إلى صفحة متاحة',
      server: 'إصلاح خطأ الخادم في {page}',
    },
    why: 'خطأ {status} لدى {bots}. الطلبات الفاشلة: {count}. الروبوت الذي يتلقى خطأً يغادر دون قراءة صفحتك.',
    how: {
      blocked: [
        'ابحث عن قاعدة جدار الحماية أو الحماية من الروبوتات التي توقف {bots}.',
        'اسمح للروبوت حسب اسمه وعناوينه المنشورة، حتى تبقى الروبوتات المنتحلة خارجاً.',
      ],
      missing: [
        'ابحث عن أقرب صفحة متاحة إلى {page}، أو أعد الصفحة.',
        'أضف إعادة توجيه دائمة (301) من {page} إليها.',
      ],
      server: [
        'ابحث عن أخطاء {page} في سجلات الخادم أو الاستضافة.',
        'أصلح السبب، ثم افتح الصفحة دون تسجيل الدخول.',
      ],
    },
    doneWhen:
      'يقرأ روبوت من النوع نفسه ({type}) الصفحة {page} مجدداً. يتم التحقق من طلبات روبوتات الذكاء الاصطناعي.',
    types: { user: 'جلب المستخدم', search: 'فهرس البحث', training: 'التدريب' },
    role: 'مطور ويب',
  },
});

/** The task's title, why, steps, done-when and role for one error, in `language`. */
export function botErrorTaskText({ page, kind, type, status, hits, bots }, language) {
  const locale = taskLocale(language);
  const copy = BOT_ERROR_COPY[locale];
  const values = {
    page,
    status,
    bots: new Intl.ListFormat(locale, { type: 'conjunction' }).format(bots),
    count: new Intl.NumberFormat(locale).format(hits),
    type: copy.types[type],
  };
  const fill = (text) => text.replace(/\{(\w+)\}/g, (match, name) => values[name] ?? match);
  return {
    title: fill(copy.title[kind]),
    why: fill(copy.why),
    how: copy.how[kind].map(fill),
    doneWhen: fill(copy.doneWhen),
    role: copy.role,
  };
}
