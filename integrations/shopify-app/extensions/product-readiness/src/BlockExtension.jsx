import "@shopify/ui-extensions/preact";
import { render } from "preact";
import { useEffect, useState } from "preact/hooks";

/**
 * AI shopping readiness on a product's page in the Shopify admin (#3812).
 *
 * Reads the product's score and checks from Ansvisor's API
 * (GET /shopify/admin/products/:id/readiness, server/src/routes/shopify-admin.js).
 * A relative address goes to the app's own URL, and Shopify adds its session
 * token to the request, which names the store. Each missing point is shown
 * with what it costs and its fix, the costliest first; a check Ansvisor can't
 * make yet says how to make it. The points are paged: Shopify hides what is
 * past 300px behind "Show more" and warns "This block is too tall" when a
 * block goes on much longer.
 */

export default async () => {
  render(<Extension />, document.body);
};

const ORDER = [
  "aiCards",
  "gtin",
  "image",
  "inStock",
  "price",
  "description",
  "typeFirst",
  "category",
  "brand",
  "structuredData",
];

const PAGE_SIZE = 2;

const t = (key, values) => shopify.i18n.translate(key, values);

function platformList(platforms) {
  return platforms
    .map((platform) => t(`platforms.${platform}`) || platform)
    .join(", ");
}

function checkText(check) {
  if (check.key === "aiCards" && check.status === "pass") {
    return t("checks.aiCards.pass", {
      count: check.detail.shown,
      platforms: platformList(check.detail.platforms),
      date: shopify.i18n.formatDate(new Date(check.detail.lastSeenAt), {
        dateStyle: "medium",
      }),
    });
  }
  if (check.key === "structuredData" && check.status === "missing") {
    return check.detail?.noSchema
      ? t("checks.structuredData.noSchema")
      : t("checks.structuredData.missing", {
          fields: check.detail?.fields?.join(", ") ?? "",
        });
  }
  return t(`checks.${check.key}.${check.status}`);
}

function Extension() {
  const productId = shopify.data.selected?.[0]?.id;
  const [state, setState] = useState({ loading: true });

  useEffect(() => {
    if (!productId) return;
    let active = true;
    const id = encodeURIComponent(productId);
    fetch(`/shopify/admin/products/${id}/readiness`)
      .then((res) =>
        res.ok ? res.json() : Promise.reject(new Error(String(res.status))),
      )
      .then((data) => active && setState({ data }))
      .catch(() => active && setState({ failed: true }));
    return () => {
      active = false;
    };
  }, [productId]);

  if (state.loading) {
    return (
      <s-admin-block heading={t("heading")}>
        <s-spinner accessibilityLabel={t("loading")} />
      </s-admin-block>
    );
  }
  if (state.failed || state.data?.status !== "ok") {
    const status = state.failed ? "failed" : (state.data?.status ?? "failed");
    return (
      <s-admin-block heading={t("heading")}>
        <s-paragraph>{t(`status.${status}`)}</s-paragraph>
      </s-admin-block>
    );
  }

  return <Readiness {...state.data} />;
}

function Readiness({ score, checks, product }) {
  const [page, setPage] = useState(0);
  const byKey = new Map(checks.map((check) => [check.key, check]));
  const withStatus = (status) =>
    ORDER.map((key) => byKey.get(key)).filter((c) => c?.status === status);
  const missing = withStatus("missing").sort((a, b) => b.points - a.points);
  const todo = [...missing, ...withStatus("unknown")];
  const passed = withStatus("pass");
  const onCards = passed.find((check) => check.key === "aiCards");
  const done = passed.filter((check) => check.key !== "aiCards");
  const pages = Math.ceil(todo.length / PAGE_SIZE);
  const first = page * PAGE_SIZE;
  const shown = todo.slice(first, first + PAGE_SIZE);
  const tone = score >= 80 ? "success" : score >= 50 ? "warning" : "critical";
  const scoreText = t("score", { score });

  return (
    <s-admin-block
      heading={t("heading")}
      collapsedSummary={`${scoreText} · ${t(`tone.${tone}`)}`}
    >
      <s-stack gap="small">
        <s-stack direction="inline" gap="small-200" alignItems="center">
          <s-heading>{scoreText}</s-heading>
          <s-badge tone={tone}>{t(`tone.${tone}`)}</s-badge>
          <s-link href={product.ansvisorUrl} target="_blank">
            {t("open")}
          </s-link>
        </s-stack>

        {pages > 1 && (
          <s-stack direction="inline" gap="small-200" alignItems="center">
            <s-button disabled={page === 0} onClick={() => setPage(page - 1)}>
              {t("previous")}
            </s-button>
            <s-text>
              {t("range", {
                from: first + 1,
                to: first + shown.length,
                total: todo.length,
              })}
            </s-text>
            <s-button
              disabled={page >= pages - 1}
              onClick={() => setPage(page + 1)}
            >
              {t("next")}
            </s-button>
          </s-stack>
        )}

        {shown.map((check) => (
          <s-stack key={check.key} gap="small-300">
            <s-stack direction="inline" gap="small-200" alignItems="center">
              <s-text type="strong">{t(`checks.${check.key}.title`)}</s-text>
              {check.status === "missing" ? (
                <s-badge tone="critical">
                  {t("points", { points: check.points })}
                </s-badge>
              ) : (
                <s-badge>{t("notChecked")}</s-badge>
              )}
            </s-stack>
            <s-text>{checkText(check)}</s-text>
          </s-stack>
        ))}

        {onCards && <s-text color="subdued">{checkText(onCards)}</s-text>}
        {done.length > 0 && (
          <s-text color="subdued">
            {t("done", {
              checks: done
                .map((check) => t(`checks.${check.key}.title`))
                .join(", "),
            })}
          </s-text>
        )}
      </s-stack>
    </s-admin-block>
  );
}
