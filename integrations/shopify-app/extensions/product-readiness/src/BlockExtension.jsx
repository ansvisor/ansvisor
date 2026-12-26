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
 * with what it costs and its fix; a check Ansvisor can't make yet says how
 * to make it.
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

  const { score, checks, product } = state.data;
  const byKey = new Map(checks.map((check) => [check.key, check]));
  const missing = ORDER.map((key) => byKey.get(key)).filter(
    (c) => c?.status === "missing",
  );
  const unknown = ORDER.map((key) => byKey.get(key)).filter(
    (c) => c?.status === "unknown",
  );
  const passed = ORDER.map((key) => byKey.get(key)).filter(
    (c) => c?.status === "pass",
  );
  const tone = score >= 80 ? "success" : score >= 50 ? "warning" : "critical";

  return (
    <s-admin-block heading={t("heading")}>
      <s-stack gap="base">
        <s-stack direction="inline" gap="small-200" alignItems="center">
          <s-heading>{t("score", { score })}</s-heading>
          <s-badge tone={tone}>{t(`tone.${tone}`)}</s-badge>
        </s-stack>
        <s-text color="subdued">{t("lead")}</s-text>

        {missing.length > 0 && (
          <s-stack gap="small">
            <s-heading>{t("missingHeading")}</s-heading>
            {missing.map((check) => (
              <s-stack key={check.key} gap="small-300">
                <s-stack direction="inline" gap="small-200" alignItems="center">
                  <s-text type="strong">
                    {t(`checks.${check.key}.title`)}
                  </s-text>
                  <s-badge tone="critical">
                    {t("points", { points: check.points })}
                  </s-badge>
                </s-stack>
                <s-text>{checkText(check)}</s-text>
              </s-stack>
            ))}
          </s-stack>
        )}

        {unknown.length > 0 && (
          <s-stack gap="small">
            <s-heading>{t("unknownHeading")}</s-heading>
            {unknown.map((check) => (
              <s-stack key={check.key} gap="small-300">
                <s-text type="strong">{t(`checks.${check.key}.title`)}</s-text>
                <s-text color="subdued">{checkText(check)}</s-text>
              </s-stack>
            ))}
          </s-stack>
        )}

        {passed.length > 0 && (
          <s-stack gap="small-300">
            <s-heading>{t("passHeading")}</s-heading>
            {passed.map((check) => (
              <s-text key={check.key}>
                {check.key === "aiCards"
                  ? checkText(check)
                  : t(`checks.${check.key}.title`)}
              </s-text>
            ))}
          </s-stack>
        )}

        <s-link href={product.ansvisorUrl} target="_blank">
          {t("open")}
        </s-link>
      </s-stack>
    </s-admin-block>
  );
}
