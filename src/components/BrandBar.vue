<template>
	<div class="brand-bar is-flex is-align-items-flex-end has-text-white">
		<figure class="image _is-wordmark mb-3">
			<img alt="Atrio" src="../assets/img/logo/atrio-wordmark-light.svg">
		</figure>
		<span class="intro-text atrio-brand-line ml-4">
			<a :href="`https://github.com/peppeaiello/atrio/releases/tag/v${version}`" rel="noopener" target="_blank">v{{ version }}</a>
			<span aria-hidden="true">·</span>
			<span>{{ $t('The front door of your home server') }}</span>
			<span aria-hidden="true">·</span>
			<a href="https://github.com/IceWhaleTech/CasaOS-UI" rel="noopener" target="_blank">{{ $t('based on CasaOS-UI by IceWhale') }}</a>
		</span>

	</div>
</template>

<script>
export default {
	name: "brand-bar",
	components: {},
	computed: {
		version() {
			/* global __ATRIO_VERSION__ */
			return __ATRIO_VERSION__
		},
	},
}
</script>

<style lang="scss" scoped>
.brand-bar {
	position: fixed;
	left: 2rem;
	bottom: 0;
	//z-index: 10;

	// Only the line itself: the spans inside it would otherwise sit higher than the links
	> span {
		margin-bottom: 7px;
	}

	.intro-text {
		font-weight: 400;
		font-size: 0.875rem;
		line-height: 1.25rem;
		color: rgba(255, 255, 255, 0.6);

		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;

		vertical-align: text-bottom;
	}
}

@media screen and (max-width: 480px) {
	.brand-bar {
		left: 0;
		bottom: 3rem;
		display: flex;
		width: 100%;
		justify-content: center;
		font-size: 0.875rem;

		.image.is-32x32 {
			height: 24px;
			width: 24px;
		}

		.is-size-4 {
			font-size: 1.25rem !important;
		}
	}
}

._is-wordmark {
	height: 1.625rem;

	img {
		height: 100%;
		width: auto;
	}
}

.atrio-brand-line {
	display: inline-flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 0.375rem;
	color: var(--atrio-text-muted);

	a {
		color: var(--atrio-text-soft);

		&:hover {
			color: var(--atrio-text);
		}
	}
}
</style>
