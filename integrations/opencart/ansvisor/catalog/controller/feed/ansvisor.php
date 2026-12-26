<?php
namespace Opencart\Catalog\Controller\Extension\Ansvisor\Feed;
/**
 * Class Ansvisor
 *
 * The store's catalog as JSON, for Ansvisor's OpenCart connector
 * (server/src/connectors/opencart). Read-only: it answers GET only, with
 * the enabled products of this store in its default language, at the
 * default customer group's prices, and nothing about customers or orders.
 *
 * GET index.php?route=extension/ansvisor/feed/ansvisor&page=1&limit=50
 * with the key from the extension's settings in an `X-Ansvisor-Key` header.
 *
 * @package Opencart\Catalog\Controller\Extension\Ansvisor\Feed
 */
class Ansvisor extends \Opencart\System\Engine\Controller {
	private const VERSION = '1.0.0';
	private const DEFAULT_LIMIT = 50;
	private const MAX_LIMIT = 100;

	/**
	 * @var array<int, string>
	 */
	private array $paths = [];

	/**
	 * @var array<int, string>
	 */
	private array $brands = [];

	/**
	 * Index
	 *
	 * @return void
	 */
	public function index(): void {
		if (!$this->config->get('feed_ansvisor_status')) {
			$this->answer(['error' => 'The Ansvisor catalog feed is disabled.'], '403 Forbidden');

			return;
		}

		$key = (string)$this->config->get('feed_ansvisor_key');
		$given = (string)($this->request->server['HTTP_X_ANSVISOR_KEY'] ?? '');

		if ($key === '' || !hash_equals($key, $given)) {
			$this->answer(['error' => 'The key is missing or wrong.'], '401 Unauthorized');

			return;
		}

		if (($this->request->server['REQUEST_METHOD'] ?? 'GET') !== 'GET') {
			$this->answer(['error' => 'Only GET is supported.'], '405 Method Not Allowed');

			return;
		}

		$page = min(100000, max(1, (int)($this->request->get['page'] ?? 1)));
		$limit = (int)($this->request->get['limit'] ?? self::DEFAULT_LIMIT);
		$limit = min(self::MAX_LIMIT, max(1, $limit));

		// The same products the storefront lists: enabled, available, in this store and named in its language.
		$from = " FROM `" . DB_PREFIX . "product` `p` INNER JOIN `" . DB_PREFIX . "product_to_store` `p2s` ON (`p2s`.`product_id` = `p`.`product_id`) INNER JOIN `" . DB_PREFIX . "product_description` `pd` ON (`pd`.`product_id` = `p`.`product_id`) WHERE `p2s`.`store_id` = '" . (int)$this->config->get('config_store_id') . "' AND `pd`.`language_id` = '" . (int)$this->config->get('config_language_id') . "' AND `p`.`status` = '1' AND `p`.`date_available` <= NOW()";

		$total = (int)$this->db->query("SELECT COUNT(*) AS `total`" . $from)->row['total'];

		$query = $this->db->query("SELECT `p`.`product_id`" . $from . " ORDER BY `p`.`product_id` ASC LIMIT " . (($page - 1) * $limit) . "," . $limit);

		$this->load->model('catalog/product');

		$products = [];

		foreach ($query->rows as $row) {
			$product = $this->product((int)$row['product_id']);

			if ($product) {
				$products[] = $product;
			}
		}

		$this->answer([
			'store' => [
				'name'      => $this->text((string)$this->config->get('config_name')),
				'url'       => (string)$this->config->get('config_url'),
				'currency'  => (string)$this->config->get('config_currency'),
				'language'  => (string)$this->config->get('config_language'),
				'opencart'  => VERSION,
				'extension' => self::VERSION
			],
			'page'     => $page,
			'limit'    => $limit,
			'total'    => $total,
			'products' => $products
		]);
	}

	/**
	 * One product, as the storefront shows it.
	 *
	 * @param int $product_id
	 *
	 * @return array<string, mixed>
	 */
	private function product(int $product_id): array {
		$info = $this->model_catalog_product->getProduct($product_id);

		if (!$info) {
			return [];
		}

		$tax_class_id = (int)$info['tax_class_id'];
		$price = (float)$info['price'];
		$special = isset($info['special']) && (float)$info['special'] > 0 ? (float)$info['special'] : null;

		$images = [];

		if ($info['image']) {
			$images[] = $this->image((string)$info['image']);
		}

		foreach ($this->model_catalog_product->getImages($product_id) as $image) {
			if ($image['image']) {
				$images[] = $this->image((string)$image['image']);
			}
		}

		$categories = [];

		foreach ($this->model_catalog_product->getCategories($product_id) as $category) {
			$path = $this->path((int)$category['category_id']);

			if ($path !== '') {
				$categories[] = $path;
			}
		}

		// A variant (OpenCart 4) is its master product with some options already chosen.
		$master_id = (int)($info['master_id'] ?? 0);
		$master = null;
		$chosen = [];
		$options = [];
		$variant = [];
		$fixed = [];

		if ($master_id) {
			$master_info = $this->model_catalog_product->getProduct($master_id);

			if ($master_info) {
				$master = ['id' => $master_id, 'name' => $this->text((string)$master_info['name'])];
			}

			$variant = is_array($info['variant'] ?? null) ? $info['variant'] : [];
			// As on the product page: the shopper still picks the options the variant doesn't fix.
			$fixed = is_array($info['override']['variant'] ?? null) ? $info['override']['variant'] : [];
		}

		$base = $special ?? $price;

		foreach ($this->model_catalog_product->getOptions($master_id ?: $product_id) as $option) {
			$product_option_id = $option['product_option_id'];

			if (isset($fixed[$product_option_id])) {
				$picked = $variant[$product_option_id] ?? '';

				foreach ($option['product_option_value'] ?? [] as $value) {
					if (!is_array($picked) && (int)$value['product_option_value_id'] === (int)$picked) {
						$chosen[] = ['name' => $this->text((string)$option['name']), 'value' => $this->text((string)$value['name'])];
					}
				}

				continue;
			}

			// Text, date and file options have nothing to choose from.
			if (!in_array($option['type'], ['select', 'radio', 'checkbox'])) {
				continue;
			}

			$values = [];

			foreach ($option['product_option_value'] ?? [] as $value) {
				$change = ($value['price_prefix'] === '-' ? -1 : 1) * (float)$value['price'];

				$values[] = [
					'id'        => (int)$value['product_option_value_id'],
					'name'      => $this->text((string)$value['name']),
					// What choosing it adds to the price shown, tax included where the store shows it.
					'price'     => round($this->money($base + $change, $tax_class_id) - $this->money($base, $tax_class_id), 4),
					// As on the product page: a value that tracks stock and has none isn't offered.
					'available' => !$value['subtract'] || (int)$value['quantity'] > 0
				];
			}

			$options[] = [
				'id'       => (int)$product_option_id,
				'name'     => $this->text((string)$option['name']),
				'type'     => (string)$option['type'],
				'required' => (bool)$option['required'],
				'values'   => $values
			];
		}

		// OpenCart 4.1 keeps the codes in their own table; 4.0 keeps them on the product.
		$codes = [];

		foreach (['sku', 'upc', 'ean', 'jan', 'isbn', 'mpn'] as $code) {
			$codes[$code] = trim((string)($info[$code] ?? ''));
		}

		if (version_compare(VERSION, '4.1.0.0', '>=')) {
			foreach ($this->model_catalog_product->getCodes($product_id) as $row) {
				$code = strtolower((string)$row['code']);

				if (isset($codes[$code]) && trim((string)$row['value']) !== '') {
					$codes[$code] = trim((string)$row['value']);
				}
			}
		}

		return [
			'id'             => $product_id,
			'master'         => $master,
			'variant'        => $chosen,
			'name'           => $this->text((string)$info['name']),
			'description'    => html_entity_decode((string)$info['description'], ENT_QUOTES, 'UTF-8'),
			'url'            => $this->url->link('product/product', 'language=' . $this->config->get('config_language') . '&product_id=' . $product_id, true),
			'model'          => (string)$info['model'],
			'sku'            => $codes['sku'],
			'upc'            => $codes['upc'],
			'ean'            => $codes['ean'],
			'jan'            => $codes['jan'],
			'isbn'           => $codes['isbn'],
			'mpn'            => $codes['mpn'],
			'manufacturer'   => $this->brand((int)$info['manufacturer_id']),
			'price'          => $this->money($price, $tax_class_id),
			'special'        => $special === null ? null : $this->money($special, $tax_class_id),
			'quantity'       => (int)$info['quantity'],
			'stock_status'   => $this->stockStatus((int)$info['stock_status_id']),
			'images'         => $images,
			'categories'     => $categories,
			'options'        => $options,
			'date_modified'  => (string)$info['date_modified']
		];
	}

	/**
	 * A price with the store's taxes, where the store shows prices with tax.
	 *
	 * @param float $value
	 * @param int   $tax_class_id
	 *
	 * @return float
	 */
	private function taxed(float $value, int $tax_class_id): float {
		return (float)$this->tax->calculate($value, $tax_class_id, (bool)$this->config->get('config_tax'));
	}

	/**
	 * A price as the store shows it, in the store's own currency.
	 *
	 * @param float $value
	 * @param int   $tax_class_id
	 *
	 * @return float
	 */
	private function money(float $value, int $tax_class_id): float {
		return (float)$this->currency->format($this->taxed($value, $tax_class_id), (string)$this->config->get('config_currency'), 0, false);
	}

	/**
	 * A name as plain text: OpenCart keeps names with HTML entities.
	 *
	 * @param string $value
	 *
	 * @return string
	 */
	private function text(string $value): string {
		return trim(html_entity_decode($value, ENT_QUOTES, 'UTF-8'));
	}

	/**
	 * The address of an image under the store's image folder.
	 *
	 * @param string $path
	 *
	 * @return string
	 */
	private function image(string $path): string {
		return $this->config->get('config_url') . 'image/' . implode('/', array_map('rawurlencode', explode('/', html_entity_decode($path, ENT_QUOTES, 'UTF-8'))));
	}

	/**
	 * A category with its parents: "Desktops > Mac".
	 *
	 * @param int $category_id
	 *
	 * @return string
	 */
	private function path(int $category_id): string {
		if (!isset($this->paths[$category_id])) {
			$query = $this->db->query("SELECT `cd`.`name` FROM `" . DB_PREFIX . "category_path` `cp` INNER JOIN `" . DB_PREFIX . "category` `c` ON (`c`.`category_id` = `cp`.`category_id` AND `c`.`status` = '1') INNER JOIN `" . DB_PREFIX . "category_description` `cd` ON (`cd`.`category_id` = `cp`.`path_id`) WHERE `cp`.`category_id` = '" . (int)$category_id . "' AND `cd`.`language_id` = '" . (int)$this->config->get('config_language_id') . "' ORDER BY `cp`.`level` ASC");

			$this->paths[$category_id] = implode(' > ', array_map(fn (array $row): string => $this->text((string)$row['name']), $query->rows));
		}

		return $this->paths[$category_id];
	}

	/**
	 * A manufacturer's name.
	 *
	 * @param int $manufacturer_id
	 *
	 * @return string
	 */
	private function brand(int $manufacturer_id): string {
		if (!$manufacturer_id) {
			return '';
		}

		if (!isset($this->brands[$manufacturer_id])) {
			$query = $this->db->query("SELECT `name` FROM `" . DB_PREFIX . "manufacturer` WHERE `manufacturer_id` = '" . (int)$manufacturer_id . "'");

			$this->brands[$manufacturer_id] = $query->num_rows ? $this->text((string)$query->row['name']) : '';
		}

		return $this->brands[$manufacturer_id];
	}

	/**
	 * What the store shows for a product with no stock left: "Out Of Stock", "Pre-Order".
	 *
	 * @param int $stock_status_id
	 *
	 * @return string
	 */
	private function stockStatus(int $stock_status_id): string {
		$query = $this->db->query("SELECT `name` FROM `" . DB_PREFIX . "stock_status` WHERE `stock_status_id` = '" . (int)$stock_status_id . "' AND `language_id` = '" . (int)$this->config->get('config_language_id') . "'");

		return $query->num_rows ? $this->text((string)$query->row['name']) : '';
	}

	/**
	 * Answers JSON.
	 *
	 * @param array<string, mixed> $json
	 * @param string               $status
	 *
	 * @return void
	 */
	private function answer(array $json, string $status = ''): void {
		if ($status) {
			$this->response->addHeader(($this->request->server['SERVER_PROTOCOL'] ?? 'HTTP/1.1') . ' ' . $status);
		}

		$this->response->addHeader('Content-Type: application/json');
		$this->response->addHeader('Cache-Control: no-store');
		$this->response->setOutput(json_encode($json, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE));
	}
}
