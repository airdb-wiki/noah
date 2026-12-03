import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import starlightLinksValidator from 'starlight-links-validator';
import markdocGrammar from './grammars/markdoc.tmLanguage.json';
import expressiveCode from 'astro-expressive-code';
import mdx from '@astrojs/mdx';

export const locales = {
	root: { label: '简体中文', lang: 'zh-CN' },
};

const NETLIFY_PREVIEW_SITE = process.env.CONTEXT !== 'production' && process.env.DEPLOY_PRIME_URL;
const site = NETLIFY_PREVIEW_SITE || 'https://airdb.wiki/';

export default defineConfig({
	site,
	base: '/noah/',
	trailingSlash: 'always',
	integrations: [
		expressiveCode(),
		mdx(),
		starlight({
			title: 'Noah Docs',
			description: 'Noah 物联网设备与集群管理中心的系统架构、交互流程与协议规范',
			favicon: '/favicon.png',
			social: [
				{ label: 'GitHub', icon: 'github', href: 'https://github.com/airdb/noah' },
			],
			customCss: process.env.NO_GRADIENTS ? [] : ['./src/assets/landing.css'],
			locales,
			sidebar: [
				{
					label: '总览与设计方案',
					items: [
						{ label: '项目定位与生态全景', link: '/' },
						{ label: '架构决策与演进路线', slug: 'overview/roadmap' },
					],
				},
				{
					label: '系统架构',
					items: [
						{ label: '整体系统架构图', slug: 'architecture/system' },
						{ label: '运行时与启动框架', slug: 'architecture/runtime' },
						{ label: '部署与跨站网络拓扑', slug: 'architecture/deployment' },
					],
				},
				{
					label: '核心组件',
					items: [
						{ label: '后端业务模块 (noah)', slug: 'components/backend-apps' },
						{ label: '数据存储与基础能力', slug: 'components/data-and-infra' },
						{ label: '控制面前端 (noah-web)', slug: 'components/noah-web' },
						{ label: '宿主机代理 (noah-agent)', slug: 'components/noah-agent' },
					],
				},
				{
					label: '核心交互流程',
					items: [
						{ label: 'GitHub OAuth 与会话鉴权', slug: 'flows/github-oauth' },
						{ label: '业务链路交互图', slug: 'flows/runtime-interactions' },
					],
				},
				{
					label: '协议与 API 规范',
					items: [
						{ label: 'Protobuf / Buf 与 BSR 治理', slug: 'protocols/overview' },
						{ label: 'HTTP API 接口总览', slug: 'protocols/api-reference' },
						{ label: '配置与环境变量参考', slug: 'protocols/configuration' },
					],
				},
			],
			expressiveCode: { shiki: { langs: [markdocGrammar] } },
			plugins: process.env.CHECK_LINKS
				? [
						starlightLinksValidator({
							errorOnFallbackPages: false,
							errorOnInconsistentLocale: true,
						}),
					]
				: [],
		}),
	],
});
