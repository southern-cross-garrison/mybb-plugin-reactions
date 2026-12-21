import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '../helpers/fixtures';
import { loginAs, loginToAdminCp } from '../helpers/auth';
import { DEVENV_DIR } from '../helpers/config';
import { runPhp } from '../helpers/container';
import { execute, mainThread, query, queryOne, reactionOf, setUserColumn, T } from '../helpers/db';
import { clickReact, openThread, pickReaction, reactButton } from '../helpers/reactions';
import { RowDataPacket } from 'mysql2/promise';

const opening = () => mainThread().pids[0];

/** The garrison theme's export, as scripts/install-theme.sh fetched it. */
const GARRISON_THEME_XML = path.join(DEVENV_DIR, 'cache/theme/SCG-Responsive.xml');

/** The template set a theme renders with. */
async function templateSetOf(tid: number): Promise<number> {
	const output = await runPhp(`
$theme = $db->fetch_array($db->simple_select('themes', 'properties', 'tid = ${tid}'));
$properties = my_unserialize($theme['properties']);
echo (int)$properties['templateset'];
`);
	return Number(output.trim());
}

/** How many times a template set's copy of a template carries a piece of text. */
async function occurrencesIn(sid: number, title: string, text: string): Promise<number> {
	const rows = await query<RowDataPacket>(
		`SELECT template FROM ${T('templates')} WHERE title = ? AND sid = ?`,
		[title, sid]
	);
	return rows.length ? String(rows[0].template).split(text).length - 1 : 0;
}

/**
 * The bar is put into the post by a template edit, anchored on the IP address row, so it
 * has to land in the right place on MyBB's own templates as well as on the garrison theme's.
 */
test.describe('the bar on each theme', () => {
	test('on the garrison theme it sits in the post card, in its bottom right corner', async ({
		page,
	}) => {
		await loginAs(page, 'trooper1');
		await openThread(page);

		const post = page.locator(`#post_${opening()}`);
		// Last in the card's body, under the IP address row.
		await expect(post.locator('.card-body > .reactions:last-child')).toHaveCount(1);
		// Outside the message: quick edit replaces the message's container wholesale.
		await expect(page.locator(`#pid_${opening()} .reactions`)).toHaveCount(0);

		// Its button's label lined up with the right of the card's content, under the message.
		const label = (await reactButton(page, opening())
			.locator('.reactions-button-label')
			.boundingBox())!;
		const message = (await page.locator(`#pid_${opening()}`).boundingBox())!;
		expect(Math.abs(label.x + label.width - (message.x + message.width))).toBeLessThan(2);
		expect(label.y).toBeGreaterThan(message.y + message.height);

		await clickReact(page, opening());
		expect(await reactionOf('trooper1', opening())).toBe('Like');
	});

	test("on MyBB's default theme it sits in the post content, under the message", async ({
		page,
	}) => {
		const theme = await queryOne<RowDataPacket>(
			"SELECT tid FROM mybb_themes WHERE name = 'Default'"
		);
		await setUserColumn('trooper1', 'style', Number(theme!.tid));
		try {
			await loginAs(page, 'trooper1');
			await openThread(page);

			const post = page.locator(`#post_${opening()}`);
			// Last in the post's content, under the row with the IP address.
			await expect(post.locator('.post_content > .reactions:last-child')).toHaveCount(1);
			await expect(page.locator(`#pid_${opening()} .reactions`)).toHaveCount(0);
			// Only once, though both postbit templates were edited.
			await expect(page.locator('.reactions')).toHaveCount(mainThread().pids.length);

			await pickReaction(page, opening(), 'Wow');
			expect(await reactionOf('trooper1', opening())).toBe('Wow');
			await expect(reactButton(page, opening())).toHaveText('Wow');

			// The classic layout is the other template the edit made.
			await setUserColumn('trooper1', 'classicpostbit', 1);
			await openThread(page);
			await expect(
				page.locator(`#post_${opening()}.classic .post_content > .reactions:last-child`)
			).toHaveCount(1);
		} finally {
			await setUserColumn('trooper1', 'style', 0);
			await setUserColumn('trooper1', 'classicpostbit', 0);
		}
	});
});

/**
 * Activation edits the template sets the board has at the time. Everything that gives a
 * theme templates afterwards - above all a new version of the garrison theme, imported
 * over the Admin CP - has to get the bar too, without anyone reactivating the plugin.
 */
test.describe('templates that arrive after the plugin was activated', () => {
	const UPGRADED = 'SCG-Responsive (upgraded)';

	test.afterEach(async () => {
		await setUserColumn('trooper1', 'style', 0);

		const theme = await queryOne<RowDataPacket>(`SELECT tid FROM ${T('themes')} WHERE name = ?`, [
			UPGRADED,
		]);
		if (!theme) {
			return;
		}
		const tid = Number(theme.tid);
		const sid = await templateSetOf(tid);
		await execute(`DELETE FROM ${T('templates')} WHERE sid = ?`, [sid]);
		await execute(`DELETE FROM ${T('templatesets')} WHERE sid = ?`, [sid]);
		await execute(`DELETE FROM ${T('themestylesheets')} WHERE tid = ?`, [tid]);
		await execute(`DELETE FROM ${T('themes')} WHERE tid = ?`, [tid]);
		await runPhp(`
foreach((array)glob(MYBB_ROOT.'cache/themes/theme${tid}/*') as $file) { @unlink($file); }
@rmdir(MYBB_ROOT.'cache/themes/theme${tid}');
echo "ok";
`);
	});

	test('a theme imported in the Admin CP has the bar on its posts', async ({ page }) => {
		await loginToAdminCp(page);
		await page.goto('/admin/index.php?module=style-themes&action=import');
		await page.locator('input[name="local_file"]').setInputFiles({
			name: 'SCG-Responsive.xml',
			mimeType: 'text/xml',
			buffer: fs.readFileSync(GARRISON_THEME_XML),
		});
		await page.locator('#name').fill(UPGRADED);
		await page.locator('#import_stylesheets').check();
		await page.locator('#import_templates').check();
		await page.locator('input[type="submit"][value="Import Theme"]').click();
		await expect(page.locator('#flash_message')).toContainText('imported');

		const theme = await queryOne<RowDataPacket>(`SELECT tid FROM ${T('themes')} WHERE name = ?`, [
			UPGRADED,
		]);
		const tid = Number(theme!.tid);
		const sid = await templateSetOf(tid);

		// Its own copies, which the theme brought with it, carry the edits once each.
		expect(await occurrencesIn(sid, 'postbit', "{$post['reactions']}")).toBe(1);
		expect(await occurrencesIn(sid, 'postbit_classic', "{$post['reactions']}")).toBe(1);
		expect(await occurrencesIn(sid, 'usercp_options_pms', '{$reactions_usercp_option}')).toBe(1);

		await setUserColumn('trooper1', 'style', tid);
		await loginAs(page, 'trooper1');
		await openThread(page);
		await expect(page.locator(`#post_${opening()} .card-body > .reactions:last-child`)).toHaveCount(
			1
		);
		await clickReact(page, opening());
		expect(await reactionOf('trooper1', opening())).toBe('Like');
	});

	test("reverting a theme's postbit to MyBB's keeps the bar", async ({ page }) => {
		const theme = await queryOne<RowDataPacket>(
			`SELECT tid FROM ${T('themes')} WHERE name = 'Default'`
		);
		const sid = await templateSetOf(Number(theme!.tid));
		expect(await occurrencesIn(sid, 'postbit', "{$post['reactions']}")).toBe(1);

		const copyOf = async () =>
			(
				await queryOne<RowDataPacket>(
					`SELECT tid FROM ${T('templates')} WHERE title = 'postbit' AND sid = ?`,
					[sid]
				)
			)?.tid;
		const before = await copyOf();
		const group = await queryOne<RowDataPacket>(
			`SELECT gid FROM ${T('templategroups')} WHERE prefix = 'postbit'`
		);

		try {
			// The template's "Revert to Original" link, as the Admin CP has it: its click
			// handler asks for confirmation, then posts to the link.
			await loginToAdminCp(page);
			await page.goto(`/admin/index.php?module=style-templates&sid=${sid}&expand=${group!.gid}`);
			page.once('dialog', (dialog) => dialog.accept());
			await page
				.locator(`a[href*="action=revert&title=postbit&sid=${sid}&"]`)
				.first()
				.dispatchEvent('click');
			await expect(
				page.getByText('The selected template has successfully been reverted.')
			).toBeVisible();

			// The set's copy was deleted, and the one standing in for it has the bar.
			expect(await copyOf()).not.toBe(before);
			expect(await occurrencesIn(sid, 'postbit', "{$post['reactions']}")).toBe(1);
		} finally {
			// The per-test reset does not cover templates: leave the set as activation does.
			await runPhp(`
require_once MYBB_ROOT.'inc/plugins/reactions/inc/reactions_templates.php';
reactions_apply_template_edits();
echo "ok";
`);
		}
	});
});
