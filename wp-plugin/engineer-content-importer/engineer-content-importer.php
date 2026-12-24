<?php
/**
 * Plugin Name: Engineer Content Importer
 * Description: 静的サイトから書き出したコンテンツ（JSON / ZIP）を投稿として取り込みます。Engineerアプリが書き出したファイルを使用します。
 * Version:     1.0.0
 * Author:      Platin
 * Text Domain: engineer-content-importer
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'ENGINEER_CONTENT_VERSION', 1 );

/* -------------------------------------------------------------------------
 * 管理画面
 * ---------------------------------------------------------------------- */

function engineer_content_admin_menu() {
	add_management_page(
		'Engineer コンテンツ取込',
		'Engineer コンテンツ取込',
		'manage_options',
		'engineer-content-importer',
		'engineer_content_render_page'
	);
}
add_action( 'admin_menu', 'engineer_content_admin_menu' );

function engineer_content_render_page() {
	if ( ! current_user_can( 'manage_options' ) ) {
		return;
	}

	$result = null;
	if ( isset( $_POST['engineer_content_nonce'] )
		&& wp_verify_nonce( $_POST['engineer_content_nonce'], 'engineer_content_import' ) ) {
		$result = engineer_content_handle_upload();
	}

	echo '<div class="wrap"><h1>Engineer コンテンツ取込</h1>';

	if ( ! function_exists( 'update_field' ) ) {
		echo '<div class="notice notice-error"><p>ACF（Advanced Custom Fields）が有効ではありません。'
			. 'カスタムフィールドは取り込めません。</p></div>';
	}

	if ( $result ) {
		engineer_content_render_result( $result );
	}

	echo '<p>Engineerアプリで書き出した <code>.json</code> または <code>.zip</code> をアップロードしてください。'
		. '同じ取得元URLの投稿がすでにある場合は、新規作成せず<strong>更新</strong>します。</p>';

	echo '<form method="post" enctype="multipart/form-data">';
	wp_nonce_field( 'engineer_content_import', 'engineer_content_nonce' );
	echo '<p><input type="file" name="engineer_file" accept=".json,.zip" required></p>';
	echo '<p><label><input type="checkbox" name="engineer_draft" value="1"> '
		. '下書きとして取り込む（確認してから公開する場合）</label></p>';
	submit_button( '取り込む' );
	echo '</form></div>';
}

/* -------------------------------------------------------------------------
 * 取り込み
 * ---------------------------------------------------------------------- */

function engineer_content_handle_upload() {
	if ( empty( $_FILES['engineer_file']['tmp_name'] ) ) {
		return array( 'error' => 'ファイルが選択されていません。' );
	}

	$tmp  = $_FILES['engineer_file']['tmp_name'];
	$name = strtolower( $_FILES['engineer_file']['name'] );
	$dir  = null;

	if ( substr( $name, -4 ) === '.zip' ) {
		$unpacked = engineer_content_unzip( $tmp );
		if ( is_wp_error( $unpacked ) ) {
			return array( 'error' => $unpacked->get_error_message() );
		}
		$dir  = $unpacked;
		$json = file_get_contents( trailingslashit( $dir ) . 'content.json' );
	} else {
		$json = file_get_contents( $tmp );
	}

	$data = json_decode( $json, true );

	if ( ! is_array( $data ) || ( $data['format'] ?? '' ) !== 'engineer-wp-content' ) {
		return array( 'error' => 'Engineerのコンテンツファイルではありません。' );
	}
	if ( ENGINEER_CONTENT_VERSION !== (int) ( $data['version'] ?? 0 ) ) {
		return array(
			'error' => 'ファイルの形式が対応していません（ファイル: ' . (int) ( $data['version'] ?? 0 )
				. ' / プラグイン: ' . ENGINEER_CONTENT_VERSION . '）。'
				. 'アプリとプラグインの両方を最新にしてください。',
		);
	}

	$post_type = sanitize_key( $data['post_type'] ?? '' );
	if ( ! $post_type || ! post_type_exists( $post_type ) ) {
		return array( 'error' => '投稿タイプ「' . esc_html( $post_type ) . '」が存在しません。' );
	}

	$status   = isset( $_POST['engineer_draft'] ) ? 'draft' : 'publish';
	$imported = array();

	foreach ( (array) ( $data['items'] ?? array() ) as $item ) {
		$imported[] = engineer_content_import_item( $item, $post_type, $status, $dir );
	}

	if ( $dir ) {
		engineer_content_rmdir( $dir );
	}

	return array( 'items' => $imported, 'post_type' => $post_type );
}

function engineer_content_import_item( array $item, $post_type, $status, $dir ) {
	$title  = (string) ( $item['title'] ?? '' );
	$source = (string) ( $item['source_url'] ?? '' );

	// 冪等性: 取得元URLで既存の投稿を探す（タイトルの重複では判定しない）
	$existing = $source ? get_posts( array(
		'post_type'      => $post_type,
		'post_status'    => 'any',
		'posts_per_page' => 1,
		'fields'         => 'ids',
		'meta_key'       => '_engineer_source_url',
		'meta_value'     => $source,
	) ) : array();

	$postarr = array(
		'post_type'  => $post_type,
		'post_title' => $title,
	);

	if ( $existing ) {
		$post_id = $existing[0];
		$postarr['ID'] = $post_id;
		wp_update_post( $postarr, true );
		$action = 'updated';
	} else {
		$postarr['post_status'] = $status;
		$post_id = wp_insert_post( $postarr, true );
		$action  = 'created';
	}

	if ( is_wp_error( $post_id ) ) {
		return array( 'title' => $title, 'error' => $post_id->get_error_message() );
	}

	if ( $source ) {
		update_post_meta( $post_id, '_engineer_source_url', $source );
	}

	$notes = array();

	// アイキャッチ画像
	if ( ! empty( $item['thumbnail'] ) ) {
		$attachment_id = engineer_content_sideload( $item['thumbnail'], $post_id, $dir );
		if ( is_wp_error( $attachment_id ) ) {
			$notes[] = 'アイキャッチ: ' . $attachment_id->get_error_message();
		} else {
			set_post_thumbnail( $post_id, $attachment_id );
		}
	}

	// ACFフィールド（リピーターは配列のまま渡せばACFが整形する）
	if ( function_exists( 'update_field' ) ) {
		foreach ( (array) ( $item['fields'] ?? array() ) as $name => $value ) {
			$value = engineer_content_prepare_value( $value, $post_id, $dir, $notes );
			update_field( $name, $value, $post_id );
		}
	} else {
		$notes[] = 'ACFが無効のためカスタムフィールドは未取込';
	}

	return array(
		'title'   => $title,
		'id'      => $post_id,
		'action'  => $action,
		'notes'   => $notes,
		'edit'    => get_edit_post_link( $post_id, '' ),
	);
}

/**
 * 画像らしい値は添付ファイルにして ID に置き換える。配列（リピーター）は再帰。
 */
function engineer_content_prepare_value( $value, $post_id, $dir, array &$notes ) {
	if ( is_array( $value ) ) {
		foreach ( $value as $k => $v ) {
			$value[ $k ] = engineer_content_prepare_value( $v, $post_id, $dir, $notes );
		}
		return $value;
	}

	if ( ! is_string( $value ) || ! preg_match( '/\.(jpe?g|png|gif|webp|svg)$/i', strtok( $value, '?' ) ) ) {
		return $value;
	}

	$attachment_id = engineer_content_sideload( $value, $post_id, $dir );
	if ( is_wp_error( $attachment_id ) ) {
		$notes[] = basename( $value ) . ': ' . $attachment_id->get_error_message();
		return $value;   // 取り込めなければURLのまま残す
	}
	return $attachment_id;
}

/**
 * ZIP内の相対パス、または公開URLからメディアライブラリに登録する。
 * 同じファイル名の添付がすでにあれば再利用する（再取込で増やさない）。
 */
function engineer_content_sideload( $src, $post_id, $dir ) {
	require_once ABSPATH . 'wp-admin/includes/media.php';
	require_once ABSPATH . 'wp-admin/includes/file.php';
	require_once ABSPATH . 'wp-admin/includes/image.php';

	$filename = urldecode( basename( parse_url( $src, PHP_URL_PATH ) ?: $src ) );

	// El título del adjunto se pasa explícitamente: con '' WordPress lo deja
	// VACÍO (media_handle_sideload hace `if ( isset( $desc ) ) $title = $desc;`,
	// y '' está isset), y con null dependería del nombre del archivo temporal.
	$title = pathinfo( $filename, PATHINFO_FILENAME );

	$found = get_posts( array(
		'post_type'      => 'attachment',
		'post_status'    => 'inherit',
		'posts_per_page' => 1,
		'fields'         => 'ids',
		'meta_key'       => '_engineer_source_file',
		'meta_value'     => $filename,
	) );
	if ( $found ) {
		return $found[0];
	}

	if ( $dir && ! preg_match( '#^https?://#i', $src ) ) {
		$path = trailingslashit( $dir ) . ltrim( $src, '/' );
		// ZIPの外を指すパスは拒否する
		if ( strpos( realpath( $path ), realpath( $dir ) ) !== 0 || ! file_exists( $path ) ) {
			return new WP_Error( 'engineer_missing', 'ZIP内に見つかりません' );
		}
		$tmp = wp_tempnam( $filename );
		copy( $path, $tmp );
		$file = array( 'name' => $filename, 'tmp_name' => $tmp );
		$attachment_id = media_handle_sideload( $file, $post_id, $title, array( 'test_form' => false ) );
		if ( is_wp_error( $attachment_id ) && file_exists( $tmp ) ) {
			@unlink( $tmp );
		}
	} else {
		$attachment_id = media_sideload_image( $src, $post_id, $title, 'id' );
	}

	if ( ! is_wp_error( $attachment_id ) ) {
		update_post_meta( $attachment_id, '_engineer_source_file', $filename );
	}
	return $attachment_id;
}

/* -------------------------------------------------------------------------
 * ZIP / 表示
 * ---------------------------------------------------------------------- */

function engineer_content_unzip( $zip_path ) {
	WP_Filesystem();
	$dest = trailingslashit( get_temp_dir() ) . 'engineer-content-' . wp_generate_password( 8, false );
	$ok   = unzip_file( $zip_path, $dest );

	if ( is_wp_error( $ok ) ) {
		return $ok;
	}
	if ( ! file_exists( trailingslashit( $dest ) . 'content.json' ) ) {
		engineer_content_rmdir( $dest );
		return new WP_Error( 'engineer_zip', 'ZIPに content.json が含まれていません。' );
	}
	return $dest;
}

function engineer_content_rmdir( $dir ) {
	if ( ! is_dir( $dir ) ) {
		return;
	}
	foreach ( scandir( $dir ) as $entry ) {
		if ( '.' === $entry || '..' === $entry ) {
			continue;
		}
		$path = trailingslashit( $dir ) . $entry;
		is_dir( $path ) ? engineer_content_rmdir( $path ) : @unlink( $path );
	}
	@rmdir( $dir );
}

function engineer_content_render_result( $result ) {
	if ( ! empty( $result['error'] ) ) {
		echo '<div class="notice notice-error"><p>' . esc_html( $result['error'] ) . '</p></div>';
		return;
	}

	$created = 0;
	$updated = 0;
	foreach ( $result['items'] as $r ) {
		if ( ! empty( $r['error'] ) ) {
			continue;
		}
		'created' === $r['action'] ? $created++ : $updated++;
	}

	echo '<div class="notice notice-success"><p>新規 ' . (int) $created . ' 件 / 更新 ' . (int) $updated . ' 件</p></div>';

	echo '<table class="widefat striped" style="margin-bottom:20px"><thead><tr>'
		. '<th>タイトル</th><th>状態</th><th>備考</th></tr></thead><tbody>';
	foreach ( $result['items'] as $r ) {
		echo '<tr><td>';
		if ( ! empty( $r['edit'] ) ) {
			echo '<a href="' . esc_url( $r['edit'] ) . '">' . esc_html( $r['title'] ) . '</a>';
		} else {
			echo esc_html( $r['title'] );
		}
		echo '</td><td>';
		if ( ! empty( $r['error'] ) ) {
			echo '<span style="color:#b32d2e">失敗</span>';
		} else {
			echo 'created' === $r['action'] ? '新規' : '更新';
		}
		echo '</td><td>';
		echo esc_html( ! empty( $r['error'] ) ? $r['error'] : implode( ' / ', (array) $r['notes'] ) );
		echo '</td></tr>';
	}
	echo '</tbody></table>';
}
