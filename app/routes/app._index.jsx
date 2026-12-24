import { useState, useEffect } from "react";
import {
  useLoaderData,
  useActionData,
  useSubmit,
  useNavigation,
} from "react-router";
import {
  Page,
  Layout,
  Card,
  BlockStack,
  InlineStack,
  Text,
  TextField,
  Select,
  Checkbox,
  Button,
  Banner,
  Box,
  Divider,
  Badge,
} from "@shopify/polaris";
import { authenticate } from "../shopify.server";

const DEFAULT_BUILTIN_FIELDS = {
  price: true,
  stock: true,
  variantWeight: true,
  vendor: false,
  productType: false,
  sku: false,
};

const DEFAULT_SETTINGS = {
  active: true,
  drawerTitle: "Quick Compare",
  compareBtnLabel: "Compare",
  barLabel: "Compare products",
  maxItems: "3",
  ctaMode: "add_to_cart",
  ctaLabel: "Add to cart",
  highlightLowestPrice: true,
  highlightDifferences: true,
  autoInjectCards: true,
  showFloatingTrigger: true,
  position: "bottom-right",
  accentColor: "#111827",
  surfaceColor: "#ffffff",
  textColor: "#111827",
  builtinFields: { ...DEFAULT_BUILTIN_FIELDS },
  metafields: [],
};

const PRESET_COMMON_METAFIELDS = [
  { namespace: "custom", key: "material", label: "Material" },
  { namespace: "custom", key: "weight", label: "Weight" },
  { namespace: "custom", key: "dimensions", label: "Dimensions" },
  { namespace: "custom", key: "use_case", label: "Best for" },
];

const COLOR_PRESETS = [
  {
    name: "Obsidian",
    accentColor: "#111827",
    surfaceColor: "#ffffff",
    textColor: "#111827",
  },
  {
    name: "Indigo",
    accentColor: "#4338ca",
    surfaceColor: "#ffffff",
    textColor: "#111827",
  },
  {
    name: "Forest",
    accentColor: "#065f46",
    surfaceColor: "#ffffff",
    textColor: "#111827",
  },
  {
    name: "Slate",
    accentColor: "#334155",
    surfaceColor: "#f8fafc",
    textColor: "#0f172a",
  },
];

const COLOR_FIELDS = [
  { key: "accentColor", label: "Accent / Button" },
  { key: "surfaceColor", label: "Drawer Background" },
  { key: "textColor", label: "Text Color" },
];

const BUILTIN_FIELD_OPTIONS = [
  { key: "price", label: "Price (always recommended)" },
  { key: "stock", label: "Stock status (In stock / Low / Sold out)" },
  { key: "variantWeight", label: "Shipping weight (from default variant)" },
  { key: "vendor", label: "Vendor / Brand" },
  { key: "productType", label: "Product type" },
  { key: "sku", label: "SKU" },
];

const SAMPLE_PREVIEW_ITEMS = [
  {
    title: "Trail Pack 20L",
    price: "$79.00",
    lowest: true,
    stock: "In stock",
    tone: "#047857",
    bg: "#ecfdf5",
    specs: ["Ripstop Nylon", "540 g", "48 × 28 × 16 cm", "Day hike"],
  },
  {
    title: "Summit Pack 30L",
    price: "$109.00",
    lowest: false,
    stock: "Low stock",
    tone: "#b45309",
    bg: "#fffbeb",
    specs: ["Cordura 420D", "780 g", "54 × 30 × 20 cm", "Overnight"],
  },
  {
    title: "Aero Pack 15L",
    price: "$64.00",
    lowest: false,
    stock: "In stock",
    tone: "#047857",
    bg: "#ecfdf5",
    specs: ["Recycled Poly", "380 g", "42 × 25 × 14 cm", "Commute"],
  },
];

function sanitizeSettings(input) {
  const builtin = {
    ...DEFAULT_BUILTIN_FIELDS,
    ...(input?.builtinFields || {}),
  };
  const metafields = Array.isArray(input?.metafields)
    ? input.metafields
        .filter((f) => f && f.namespace && f.key)
        .map((f) => ({
          namespace: String(f.namespace).trim(),
          key: String(f.key).trim(),
          label: String(f.label || f.key).trim(),
          type: String(f.type || "single_line_text_field").trim(),
        }))
        .slice(0, 12)
    : [];

  return {
    ...DEFAULT_SETTINGS,
    ...input,
    maxItems: input?.maxItems === "2" ? "2" : "3",
    builtinFields: builtin,
    metafields,
  };
}

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);

  let savedSettings = { ...DEFAULT_SETTINGS };
  let definitions = [];
  let productCount = 0;

  try {
    const response = await admin.graphql(`
      #graphql
      query GetQuickCompareConfig {
        currentAppInstallation {
          id
          metafield(namespace: "quick_compare", key: "settings") {
            value
          }
        }
        metafieldDefinitions(ownerType: PRODUCT, first: 50) {
          nodes {
            id
            name
            namespace
            key
            type {
              name
            }
          }
        }
        products(first: 1) {
          nodes {
            id
          }
        }
      }
    `);

    const result = await response.json();
    const rawValue = result?.data?.currentAppInstallation?.metafield?.value;

    if (rawValue) {
      savedSettings = sanitizeSettings(JSON.parse(rawValue));
    }

    definitions = (result?.data?.metafieldDefinitions?.nodes || []).map(
      (node) => ({
        id: node.id,
        name: node.name,
        namespace: node.namespace,
        key: node.key,
        type: node.type?.name || "single_line_text_field",
      })
    );

    productCount = (result?.data?.products?.nodes || []).length;
  } catch (error) {
    console.error("Failed to load QuickCompare settings:", error);
  }

  return {
    shop: session.shop,
    settings: savedSettings,
    definitions,
    hasProducts: productCount > 0,
  };
};

export const action = async ({ request }) => {
  const { admin } = await authenticate.admin(request);

  try {
    const formData = await request.formData();
    const rawSettings = formData.get("settings");
    const parsedSettings = sanitizeSettings(JSON.parse(String(rawSettings)));

    const installRes = await admin.graphql(`
      #graphql
      query GetAppInstallationId {
        currentAppInstallation {
          id
        }
      }
    `);
    const installData = await installRes.json();
    const ownerId = installData?.data?.currentAppInstallation?.id;

    if (!ownerId) {
      return { ok: false, error: "Unable to resolve app installation ID." };
    }

    const mutationRes = await admin.graphql(
      `
      #graphql
      mutation SaveQuickCompareSettings($metafields: [MetafieldsSetInput!]!) {
        metafieldsSet(metafields: $metafields) {
          metafields {
            id
            namespace
            key
          }
          userErrors {
            field
            message
          }
        }
      }
    `,
      {
        variables: {
          metafields: [
            {
              ownerId,
              namespace: "quick_compare",
              key: "settings",
              type: "json",
              value: JSON.stringify(parsedSettings),
            },
          ],
        },
      }
    );

    const mutationData = await mutationRes.json();
    const userErrors = mutationData?.data?.metafieldsSet?.userErrors || [];

    if (userErrors.length > 0) {
      return { ok: false, error: userErrors[0].message };
    }

    return { ok: true };
  } catch (error) {
    console.error("Failed to save QuickCompare settings:", error);
    return { ok: false, error: "Failed to save settings. Please try again." };
  }
};

export default function QuickCompareAdmin() {
  const { shop, settings, definitions } = useLoaderData();
  const actionData = useActionData();
  const submit = useSubmit();
  const navigation = useNavigation();

  const isSaving = navigation.state === "submitting";
  const [form, setForm] = useState(settings);
  const [showBanner, setShowBanner] = useState(false);
  const [customNs, setCustomNs] = useState("custom");
  const [customKey, setCustomKey] = useState("");
  const [customLabel, setCustomLabel] = useState("");

  useEffect(() => {
    if (actionData) {
      setShowBanner(true);
    }
  }, [actionData]);

  const updateField = (key, value) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const updateBuiltinField = (key, value) => {
    setForm((prev) => ({
      ...prev,
      builtinFields: {
        ...prev.builtinFields,
        [key]: value,
      },
    }));
  };

  const isMetafieldSelected = (namespace, key) =>
    form.metafields.some((f) => f.namespace === namespace && f.key === key);

  const toggleMetafield = (def, checked) => {
    setForm((prev) => {
      if (checked) {
        if (
          prev.metafields.some(
            (f) => f.namespace === def.namespace && f.key === def.key
          )
        ) {
          return prev;
        }
        return {
          ...prev,
          metafields: [
            ...prev.metafields,
            {
              namespace: def.namespace,
              key: def.key,
              label: def.name || def.label || def.key,
              type: def.type || "single_line_text_field",
            },
          ].slice(0, 12),
        };
      }
      return {
        ...prev,
        metafields: prev.metafields.filter(
          (f) => !(f.namespace === def.namespace && f.key === def.key)
        ),
      };
    });
  };

  const updateMetafieldLabel = (index, label) => {
    setForm((prev) => {
      const next = [...prev.metafields];
      next[index] = { ...next[index], label };
      return { ...prev, metafields: next };
    });
  };

  const moveMetafield = (index, direction) => {
    setForm((prev) => {
      const target = index + direction;
      if (target < 0 || target >= prev.metafields.length) return prev;
      const next = [...prev.metafields];
      const temp = next[index];
      next[index] = next[target];
      next[target] = temp;
      return { ...prev, metafields: next };
    });
  };

  const removeMetafield = (index) => {
    setForm((prev) => ({
      ...prev,
      metafields: prev.metafields.filter((_, i) => i !== index),
    }));
  };

  const addCustomMetafield = () => {
    const ns = customNs.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "_");
    const k = customKey.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "_");
    if (!ns || !k) return;
    if (isMetafieldSelected(ns, k)) {
      setCustomKey("");
      setCustomLabel("");
      return;
    }
    setForm((prev) => ({
      ...prev,
      metafields: [
        ...prev.metafields,
        {
          namespace: ns,
          key: k,
          label: customLabel.trim() || k,
          type: "single_line_text_field",
        },
      ].slice(0, 12),
    }));
    setCustomKey("");
    setCustomLabel("");
  };

  const addPresetMetafields = () => {
    setForm((prev) => {
      const existing = new Set(
        prev.metafields.map((f) => `${f.namespace}.${f.key}`)
      );
      const additions = PRESET_COMMON_METAFIELDS.filter(
        (p) => !existing.has(`${p.namespace}.${p.key}`)
      ).map((p) => ({
        ...p,
        type: "single_line_text_field",
      }));
      return {
        ...prev,
        metafields: [...prev.metafields, ...additions].slice(0, 12),
      };
    });
  };

  const applyPreset = (preset) => {
    setForm((prev) => ({
      ...prev,
      accentColor: preset.accentColor,
      surfaceColor: preset.surfaceColor,
      textColor: preset.textColor,
    }));
  };

  const handleSave = () => {
    setShowBanner(false);
    submit({ settings: JSON.stringify(form) }, { method: "post" });
  };

  const themeEditorUrl = `https://${shop}/admin/themes/current/editor?context=apps`;
  const previewCount = form.maxItems === "2" ? 2 : 3;
  const previewItems = SAMPLE_PREVIEW_ITEMS.slice(0, previewCount);
  const previewRows =
    form.metafields.length > 0
      ? form.metafields.slice(0, 4).map((f, idx) => ({
          label: f.label || f.key,
          values: previewItems.map(
            (item) => item.specs[idx % item.specs.length]
          ),
        }))
      : [
          { label: "Material", values: previewItems.map((i) => i.specs[0]) },
          { label: "Weight", values: previewItems.map((i) => i.specs[1]) },
          { label: "Dimensions", values: previewItems.map((i) => i.specs[2]) },
        ];

  return (
    <Page
      title="QuickCompare Product Drawer"
      subtitle="Let shoppers pick 2–3 products on collection or product pages and compare specs side by side"
      primaryAction={{
        content: isSaving ? "Saving..." : "Save settings",
        onAction: handleSave,
        loading: isSaving,
      }}
      secondaryActions={[
        {
          content: "Enable in Theme Editor",
          url: themeEditorUrl,
          external: true,
        },
      ]}
    >
      <BlockStack gap="500">
        {showBanner && actionData?.ok && (
          <Banner
            title="Comparison drawer settings saved"
            tone="success"
            onDismiss={() => setShowBanner(false)}
          >
            <p>
              Your configuration is live. Make sure the{" "}
              <strong>QuickCompare Product Drawer</strong> app embed is enabled
              in{" "}
              <a href={themeEditorUrl} target="_blank" rel="noreferrer">
                Theme Editor &rarr; App embeds
              </a>
              .
            </p>
          </Banner>
        )}

        {showBanner && actionData?.ok === false && (
          <Banner
            title="Could not save settings"
            tone="critical"
            onDismiss={() => setShowBanner(false)}
          >
            <p>{actionData.error}</p>
          </Banner>
        )}

        <Card>
          <BlockStack gap="300">
            <InlineStack align="space-between" blockAlign="center">
              <Text as="h2" variant="headingMd">
                Live Drawer Preview
              </Text>
              <InlineStack gap="200">
                <Badge tone="info">Scope: read_products only</Badge>
                <Badge tone={form.active ? "success" : "subdued"}>
                  {form.active ? "Active" : "Disabled"}
                </Badge>
              </InlineStack>
            </InlineStack>

            <Box
              borderWidth="025"
              borderColor="border"
              borderRadius="300"
              overflowX="hidden"
              overflowY="hidden"
            >
              <div
                style={{
                  backgroundColor: form.surfaceColor,
                  color: form.textColor,
                  padding: "16px",
                  opacity: form.active ? 1 : 0.45,
                  fontFamily:
                    "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    paddingBottom: "12px",
                    borderBottom: "1px solid rgba(15, 23, 42, 0.1)",
                    marginBottom: "12px",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "8px",
                    }}
                  >
                    <strong style={{ fontSize: "15px" }}>
                      {form.drawerTitle || "Quick Compare"}
                    </strong>
                    <span
                      style={{
                        fontSize: "11px",
                        padding: "2px 8px",
                        borderRadius: "999px",
                        backgroundColor: "rgba(15, 23, 42, 0.08)",
                      }}
                    >
                      {previewCount} / {previewCount} selected
                    </span>
                  </div>
                  <span style={{ fontSize: "12px", opacity: 0.65 }}>
                    Highlight differences &nbsp;&middot;&nbsp; Close &times;
                  </span>
                </div>

                <div style={{ overflowX: "auto" }}>
                  <table
                    style={{
                      width: "100%",
                      borderCollapse: "collapse",
                      fontSize: "12px",
                    }}
                  >
                    <thead>
                      <tr>
                        <th
                          style={{
                            textAlign: "left",
                            padding: "6px 8px",
                            width: "110px",
                            opacity: 0.6,
                            fontWeight: 600,
                          }}
                        >
                          Spec
                        </th>
                        {previewItems.map((item) => (
                          <th
                            key={item.title}
                            style={{
                              textAlign: "left",
                              padding: "6px 8px",
                              fontWeight: 600,
                            }}
                          >
                            {item.title}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {form.builtinFields.price && (
                        <tr
                          style={{
                            borderTop: "1px solid rgba(15, 23, 42, 0.06)",
                          }}
                        >
                          <td style={{ padding: "8px", opacity: 0.65 }}>
                            Price
                          </td>
                          {previewItems.map((item) => (
                            <td
                              key={item.title}
                              style={{ padding: "8px", fontWeight: 700 }}
                            >
                              {item.price}{" "}
                              {form.highlightLowestPrice && item.lowest && (
                                <span
                                  style={{
                                    fontSize: "10px",
                                    fontWeight: 600,
                                    color: "#047857",
                                    backgroundColor: "#ecfdf5",
                                    padding: "2px 6px",
                                    borderRadius: "999px",
                                    marginLeft: "4px",
                                  }}
                                >
                                  Best price
                                </span>
                              )}
                            </td>
                          ))}
                        </tr>
                      )}
                      {form.builtinFields.stock && (
                        <tr
                          style={{
                            borderTop: "1px solid rgba(15, 23, 42, 0.06)",
                          }}
                        >
                          <td style={{ padding: "8px", opacity: 0.65 }}>
                            Availability
                          </td>
                          {previewItems.map((item) => (
                            <td key={item.title} style={{ padding: "8px" }}>
                              <span
                                style={{
                                  fontSize: "11px",
                                  fontWeight: 600,
                                  color: item.tone,
                                  backgroundColor: item.bg,
                                  padding: "2px 8px",
                                  borderRadius: "999px",
                                }}
                              >
                                {item.stock}
                              </span>
                            </td>
                          ))}
                        </tr>
                      )}
                      {previewRows.map((row) => (
                        <tr
                          key={row.label}
                          style={{
                            borderTop: "1px solid rgba(15, 23, 42, 0.06)",
                          }}
                        >
                          <td style={{ padding: "8px", opacity: 0.65 }}>
                            {row.label}
                          </td>
                          {row.values.map((val, i) => (
                            <td key={`${row.label}-${i}`} style={{ padding: "8px" }}>
                              {val}
                            </td>
                          ))}
                        </tr>
                      ))}
                      <tr
                        style={{
                          borderTop: "1px solid rgba(15, 23, 42, 0.06)",
                        }}
                      >
                        <td style={{ padding: "8px" }} />
                        {previewItems.map((item) => (
                          <td key={`${item.title}-cta`} style={{ padding: "8px" }}>
                            <span
                              style={{
                                display: "inline-block",
                                backgroundColor: form.accentColor,
                                color: "#ffffff",
                                fontSize: "11px",
                                fontWeight: 600,
                                padding: "5px 12px",
                                borderRadius: "6px",
                              }}
                            >
                              {form.ctaLabel || "Add to cart"}
                            </span>
                          </td>
                        ))}
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </Box>
          </BlockStack>
        </Card>

        <Layout>
          <Layout.Section>
            <BlockStack gap="500">
              <Card>
                <BlockStack gap="400">
                  <InlineStack align="space-between" blockAlign="center">
                    <BlockStack gap="100">
                      <Text as="h2" variant="headingMd">
                        Product Metafields to Compare
                      </Text>
                      <Text as="p" variant="bodySm" tone="subdued">
                        Check the product metafields you want displayed as rows
                        in the storefront comparison drawer.
                      </Text>
                    </BlockStack>
                    <Button size="slim" onClick={addPresetMetafields}>
                      Add common specs
                    </Button>
                  </InlineStack>

                  {definitions.length > 0 ? (
                    <BlockStack gap="200">
                      <Text as="p" variant="bodySm" fontWeight="semibold">
                        Detected product metafield definitions (
                        {definitions.length})
                      </Text>
                      <Box
                        padding="300"
                        background="bg-surface-secondary"
                        borderRadius="200"
                      >
                        <BlockStack gap="200">
                          {definitions.map((def) => (
                            <InlineStack
                              key={def.id}
                              align="space-between"
                              blockAlign="center"
                            >
                              <Checkbox
                                label={def.name}
                                checked={isMetafieldSelected(
                                  def.namespace,
                                  def.key
                                )}
                                onChange={(checked) =>
                                  toggleMetafield(def, checked)
                                }
                              />
                              <InlineStack gap="200">
                                <Badge tone="subdued">
                                  {`${def.namespace}.${def.key}`}
                                </Badge>
                                <Badge>{def.type}</Badge>
                              </InlineStack>
                            </InlineStack>
                          ))}
                        </BlockStack>
                      </Box>
                    </BlockStack>
                  ) : (
                    <Banner tone="info" title="No product metafield definitions found yet">
                      <p>
                        You can click <strong>Add common specs</strong> above or
                        add a <code>namespace.key</code> below (such as{" "}
                        <code>custom.material</code> or{" "}
                        <code>custom.weight</code>). Built-in fields like Price,
                        Stock, and Shipping Weight work immediately without any
                        metafields.
                      </p>
                    </Banner>
                  )}

                  {form.metafields.length > 0 && (
                    <BlockStack gap="200">
                      <Text as="p" variant="bodySm" fontWeight="semibold">
                        Selected comparison rows ({form.metafields.length}/12)
                      </Text>
                      {form.metafields.map((field, idx) => (
                        <Box
                          key={`${field.namespace}.${field.key}`}
                          padding="200"
                          borderWidth="025"
                          borderColor="border"
                          borderRadius="200"
                        >
                          <InlineStack
                            align="space-between"
                            blockAlign="center"
                            gap="300"
                            wrap={false}
                          >
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <TextField
                                label="Row label"
                                labelHidden
                                value={field.label}
                                onChange={(val) =>
                                  updateMetafieldLabel(idx, val)
                                }
                                autoComplete="off"
                                prefix={`${field.namespace}.${field.key}`}
                              />
                            </div>
                            <InlineStack gap="100" wrap={false}>
                              <Button
                                size="micro"
                                disabled={idx === 0}
                                onClick={() => moveMetafield(idx, -1)}
                              >
                                Up
                              </Button>
                              <Button
                                size="micro"
                                disabled={idx === form.metafields.length - 1}
                                onClick={() => moveMetafield(idx, 1)}
                              >
                                Down
                              </Button>
                              <Button
                                size="micro"
                                tone="critical"
                                onClick={() => removeMetafield(idx)}
                              >
                                Remove
                              </Button>
                            </InlineStack>
                          </InlineStack>
                        </Box>
                      ))}
                    </BlockStack>
                  )}

                  <Divider />

                  <BlockStack gap="200">
                    <Text as="p" variant="bodySm" fontWeight="semibold">
                      Add custom metafield manually
                    </Text>
                    <InlineStack gap="200" blockAlign="end">
                      <div style={{ width: "130px" }}>
                        <TextField
                          label="Namespace"
                          value={customNs}
                          onChange={setCustomNs}
                          placeholder="custom"
                          autoComplete="off"
                        />
                      </div>
                      <div style={{ width: "160px" }}>
                        <TextField
                          label="Key"
                          value={customKey}
                          onChange={setCustomKey}
                          placeholder="material"
                          autoComplete="off"
                        />
                      </div>
                      <div style={{ flex: 1, minWidth: "140px" }}>
                        <TextField
                          label="Display label"
                          value={customLabel}
                          onChange={setCustomLabel}
                          placeholder="Material"
                          autoComplete="off"
                        />
                      </div>
                      <Button onClick={addCustomMetafield}>Add field</Button>
                    </InlineStack>
                  </BlockStack>
                </BlockStack>
              </Card>

              <Card>
                <BlockStack gap="400">
                  <Text as="h2" variant="headingMd">
                    Built-in Product Attributes
                  </Text>
                  <BlockStack gap="200">
                    {BUILTIN_FIELD_OPTIONS.map((opt) => (
                      <Checkbox
                        key={opt.key}
                        label={opt.label}
                        checked={Boolean(form.builtinFields[opt.key])}
                        onChange={(val) => updateBuiltinField(opt.key, val)}
                      />
                    ))}
                  </BlockStack>
                </BlockStack>
              </Card>
            </BlockStack>
          </Layout.Section>

          <Layout.Section variant="oneThird">
            <BlockStack gap="500">
              <Card>
                <BlockStack gap="400">
                  <Text as="h2" variant="headingMd">
                    Behavior &amp; Labels
                  </Text>

                  <Checkbox
                    label="Enable QuickCompare on storefront"
                    checked={form.active}
                    onChange={(val) => updateField("active", val)}
                  />

                  <TextField
                    label="Drawer title"
                    value={form.drawerTitle}
                    onChange={(val) => updateField("drawerTitle", val)}
                    autoComplete="off"
                  />

                  <TextField
                    label="Card button label"
                    value={form.compareBtnLabel}
                    onChange={(val) => updateField("compareBtnLabel", val)}
                    autoComplete="off"
                  />

                  <Select
                    label="Max products to compare"
                    options={[
                      { label: "Up to 3 products (Recommended)", value: "3" },
                      { label: "Up to 2 products", value: "2" },
                    ]}
                    value={form.maxItems}
                    onChange={(val) => updateField("maxItems", val)}
                  />

                  <Select
                    label="Action button behavior"
                    options={[
                      { label: "Add to cart (AJAX)", value: "add_to_cart" },
                      { label: "Direct checkout link", value: "checkout" },
                      { label: "View product page", value: "product_page" },
                    ]}
                    value={form.ctaMode}
                    onChange={(val) => updateField("ctaMode", val)}
                  />

                  <TextField
                    label="Action button label"
                    value={form.ctaLabel}
                    onChange={(val) => updateField("ctaLabel", val)}
                    autoComplete="off"
                  />

                  <Divider />

                  <BlockStack gap="200">
                    <Checkbox
                      label="Highlight lowest price"
                      checked={form.highlightLowestPrice}
                      onChange={(val) =>
                        updateField("highlightLowestPrice", val)
                      }
                    />
                    <Checkbox
                      label="Show difference highlight toggle"
                      checked={form.highlightDifferences}
                      onChange={(val) =>
                        updateField("highlightDifferences", val)
                      }
                    />
                    <Checkbox
                      label="Auto-add Compare button on collection cards"
                      checked={form.autoInjectCards}
                      onChange={(val) => updateField("autoInjectCards", val)}
                    />
                    <Checkbox
                      label="Show floating Compare pill"
                      checked={form.showFloatingTrigger}
                      onChange={(val) =>
                        updateField("showFloatingTrigger", val)
                      }
                    />
                  </BlockStack>
                </BlockStack>
              </Card>

              <Card>
                <BlockStack gap="400">
                  <Text as="h2" variant="headingMd">
                    Appearance
                  </Text>

                  <BlockStack gap="200">
                    <Text as="p" variant="bodySm" tone="subdued">
                      Color presets
                    </Text>
                    <InlineStack gap="200" wrap>
                      {COLOR_PRESETS.map((preset) => (
                        <Button
                          key={preset.name}
                          size="slim"
                          onClick={() => applyPreset(preset)}
                        >
                          {preset.name}
                        </Button>
                      ))}
                    </InlineStack>
                  </BlockStack>

                  <Divider />

                  <BlockStack gap="300">
                    {COLOR_FIELDS.map(({ key, label }) => (
                      <div
                        key={key}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: "12px",
                        }}
                      >
                        <Text as="span" variant="bodyMd">
                          {label}
                        </Text>
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "8px",
                            width: "110px",
                            flexShrink: 0,
                          }}
                        >
                          <input
                            type="color"
                            value={form[key]}
                            onChange={(e) => updateField(key, e.target.value)}
                            style={{
                              width: "30px",
                              height: "30px",
                              border: "1px solid #d1d5db",
                              borderRadius: "6px",
                              cursor: "pointer",
                              padding: "2px",
                              backgroundColor: "#ffffff",
                            }}
                          />
                          <span
                            style={{
                              fontFamily: "ui-monospace, monospace",
                              fontSize: "12px",
                              color: "#6b7280",
                            }}
                          >
                            {form[key]}
                          </span>
                        </div>
                      </div>
                    ))}
                  </BlockStack>

                  <Select
                    label="Floating pill position"
                    options={[
                      { label: "Bottom right", value: "bottom-right" },
                      { label: "Bottom left", value: "bottom-left" },
                    ]}
                    value={form.position}
                    onChange={(val) => updateField("position", val)}
                  />
                </BlockStack>
              </Card>
            </BlockStack>
          </Layout.Section>
        </Layout>
      </BlockStack>
    </Page>
  );
}
