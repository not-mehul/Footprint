<script lang="ts">
  // An empty list's drawing (style.md §11.2 allows its slow drift): footprints
  // that appear one after another, left foot then right, as if someone were
  // about to walk in. Still, and all shown faintly, under reduced motion.
  import Icon from './Icon.svelte';

  const STEPS = [0, 1, 2, 3, 4];
</script>

<span class="walking-steps" aria-hidden="true">
  {#each STEPS as i (i)}
    <span class="walk-step" class:is-right={i % 2 === 1} style:--i={i} style:left="{i * 26}px"><Icon name="footprints" size={18} /></span>
  {/each}
</span>

<style>
  .walking-steps {
    position: relative;
    display: block;
    width: 122px;
    height: 44px;
    color: var(--text-faint);
  }
  .walk-step {
    position: absolute;
    top: 2px;
    display: inline-flex;
    opacity: 0.55;
    transform: rotate(-8deg);
  }
  .walk-step.is-right {
    top: 20px;
    transform: rotate(8deg);
  }
  @media (prefers-reduced-motion: no-preference) {
    .walk-step {
      opacity: 0;
      animation: step 5.4s var(--ease-standard) infinite;
      animation-delay: calc(var(--i) * 450ms);
    }
  }
  @keyframes step {
    0% {
      opacity: 0;
      scale: 0.6;
    }
    6% {
      opacity: 0.8;
      scale: 1.05;
    }
    10% {
      scale: 1;
    }
    55% {
      opacity: 0.8;
    }
    75%,
    100% {
      opacity: 0;
    }
  }
</style>
