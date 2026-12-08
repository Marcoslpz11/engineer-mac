// 404.php generado para los temas de WordPress.
// Plantilla autocontenida: los estilos van en línea para que la página se vea
// correctamente aunque el CSS del tema no esté cargado.

const PHP_404 = `<?php
/**
 * 404 - ページが見つかりません
 */
if ( ! headers_sent() ) {
  status_header( 404 );
  nocache_headers();
}
?>
<!DOCTYPE html>
<html <?php language_attributes(); ?>>
<head>
  <meta charset="<?php bloginfo( 'charset' ); ?>">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title>404 | <?php bloginfo( 'name' ); ?></title>
  <style>
    :root {
      --e404-bg: #f7f7f5;
      --e404-card: #ffffff;
      --e404-text: #1c1c1c;
      --e404-muted: #767672;
      --e404-line: #e6e6e1;
      --e404-accent: #1c1c1c;
    }
    *, *::before, *::after { box-sizing: border-box; }
    html, body { height: 100%; }
    body.error404 {
      margin: 0;
      padding: 24px;
      display: flex;
      align-items: center;
      justify-content: center;
      background: var(--e404-bg);
      color: var(--e404-text);
      font-family: -apple-system, BlinkMacSystemFont, "Helvetica Neue",
        "Hiragino Kaku Gothic ProN", "Hiragino Sans", "Yu Gothic", "Noto Sans JP",
        Meiryo, sans-serif;
      font-size: 16px;
      line-height: 1.8;
      -webkit-font-smoothing: antialiased;
    }
    .e404 {
      width: 100%;
      max-width: 560px;
      padding: 56px 40px 48px;
      background: var(--e404-card);
      border: 1px solid var(--e404-line);
      border-radius: 4px;
      text-align: center;
    }
    .e404__code {
      margin: 0;
      font-size: 72px;
      font-weight: 300;
      letter-spacing: 0.12em;
      line-height: 1;
      color: var(--e404-text);
    }
    .e404__rule {
      width: 40px;
      height: 1px;
      margin: 28px auto;
      background: var(--e404-line);
      border: 0;
    }
    .e404__title {
      margin: 0 0 16px;
      font-size: 19px;
      font-weight: 600;
      letter-spacing: 0.04em;
    }
    .e404__text {
      margin: 0 auto 36px;
      max-width: 36em;
      font-size: 14px;
      color: var(--e404-muted);
    }
    .e404__link {
      display: inline-block;
      padding: 14px 34px;
      border: 1px solid var(--e404-accent);
      border-radius: 2px;
      color: var(--e404-accent);
      font-size: 14px;
      letter-spacing: 0.08em;
      text-decoration: none;
      transition: background-color 0.25s ease, color 0.25s ease;
    }
    .e404__link:hover,
    .e404__link:focus {
      background: var(--e404-accent);
      color: #ffffff;
    }
    @media screen and (max-width: 600px) {
      .e404 { padding: 40px 24px 36px; }
      .e404__code { font-size: 56px; }
      .e404__title { font-size: 17px; }
    }
  </style>
  <?php wp_head(); ?>
</head>
<body class="error404">
  <main class="e404">
    <p class="e404__code">404</p>
    <hr class="e404__rule">
    <h1 class="e404__title">ページが見つかりませんでした</h1>
    <p class="e404__text">
      お探しのページは削除されたか、URLが変更された可能性があります。<br>
      お手数ですが、トップページからお進みください。
    </p>
    <a class="e404__link" href="<?php echo esc_url( home_url( '/' ) ); ?>">トップページへ戻る</a>
  </main>
  <?php wp_footer(); ?>
</body>
</html>
`;

function generate404Php() {
    return PHP_404;
}

module.exports = { generate404Php, PHP_404 };
