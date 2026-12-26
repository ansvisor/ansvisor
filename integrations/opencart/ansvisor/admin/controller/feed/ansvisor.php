<?php
namespace Opencart\Admin\Controller\Extension\Ansvisor\Feed;
/**
 * Class Ansvisor
 *
 * The settings of the Ansvisor catalog feed: whether it answers, and the key
 * Ansvisor reads it with.
 *
 * @package Opencart\Admin\Controller\Extension\Ansvisor\Feed
 */
class Ansvisor extends \Opencart\System\Engine\Controller {
	/**
	 * Index
	 *
	 * @return void
	 */
	public function index(): void {
		$this->load->language('extension/ansvisor/feed/ansvisor');

		$this->document->setTitle($this->language->get('heading_title'));

		$data['breadcrumbs'] = [];

		$data['breadcrumbs'][] = [
			'text' => $this->language->get('text_home'),
			'href' => $this->url->link('common/dashboard', 'user_token=' . $this->session->data['user_token'])
		];

		$data['breadcrumbs'][] = [
			'text' => $this->language->get('text_extension'),
			'href' => $this->url->link('marketplace/extension', 'user_token=' . $this->session->data['user_token'] . '&type=feed')
		];

		$data['breadcrumbs'][] = [
			'text' => $this->language->get('heading_title'),
			'href' => $this->url->link('extension/ansvisor/feed/ansvisor', 'user_token=' . $this->session->data['user_token'])
		];

		$data['save'] = $this->url->link('extension/ansvisor/feed/ansvisor.save', 'user_token=' . $this->session->data['user_token']);
		$data['back'] = $this->url->link('marketplace/extension', 'user_token=' . $this->session->data['user_token'] . '&type=feed');

		$data['feed_ansvisor_status'] = $this->config->get('feed_ansvisor_status');

		// A key is ready before the feed is first saved; it works once saved.
		$data['feed_ansvisor_key'] = $this->config->get('feed_ansvisor_key') ?: bin2hex(random_bytes(32));

		$data['store_url'] = HTTP_CATALOG;

		$data['header'] = $this->load->controller('common/header');
		$data['column_left'] = $this->load->controller('common/column_left');
		$data['footer'] = $this->load->controller('common/footer');

		$this->response->setOutput($this->load->view('extension/ansvisor/feed/ansvisor', $data));
	}

	/**
	 * Save
	 *
	 * @return void
	 */
	public function save(): void {
		$this->load->language('extension/ansvisor/feed/ansvisor');

		$json = [];

		if (!$this->user->hasPermission('modify', 'extension/ansvisor/feed/ansvisor')) {
			$json['error'] = $this->language->get('error_permission');
		}

		$key = (string)($this->request->post['feed_ansvisor_key'] ?? '');

		if (!$json && !preg_match('/^[A-Za-z0-9]{32,128}$/', $key)) {
			$json['error'] = $this->language->get('error_key');
		}

		if (!$json) {
			// Setting
			$this->load->model('setting/setting');

			$this->model_setting_setting->editSetting('feed_ansvisor', [
				'feed_ansvisor_status' => (int)!empty($this->request->post['feed_ansvisor_status']),
				'feed_ansvisor_key'    => $key
			]);

			$json['success'] = $this->language->get('text_success');
		}

		$this->response->addHeader('Content-Type: application/json');
		$this->response->setOutput(json_encode($json));
	}
}
