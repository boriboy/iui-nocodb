<script setup lang="ts">
import { validatePassword } from 'nocodb-sdk'
import type { RuleObject } from 'ant-design-vue/es/form'

definePageMeta({
  requiresAuth: false,
})

const { $e } = useNuxtApp()

const route = useRoute()

const { appInfo, signIn } = useGlobal()

const { api, isLoading, error } = useApi({ useGlobalInstance: true })

const { t } = useI18n()

const { isEnabledOnboardingFlow, showOnboardingFlowLocalState } = useOnboardingFlow()

const { clearWorkspaces } = useWorkspace()

const formValidator = ref()

const form = reactive({
  email: '',
  password: '',
})

const formRules = {
  email: [
    // E-mail is required
    { required: true, message: t('msg.error.signUpRules.emailRequired') },
    // E-mail must be valid format
    {
      validator: (_: unknown, v: string) => {
        return new Promise((resolve, reject) => {
          if (!v?.length || validateEmail(v.trim())) return resolve()

          reject(new Error(t('msg.error.signUpRules.emailInvalid')))
        })
      },
      message: t('msg.error.signUpRules.emailInvalid'),
    },
  ] as RuleObject[],
  password: [
    {
      validator: (_: unknown, v: string) => {
        return new Promise((resolve, reject) => {
          const { error, valid } = validatePassword(v)
          if (valid) return resolve()
          reject(new Error(error))
        })
      },
    },
  ] as RuleObject[],
}

const isSubmitting = ref(false)

async function signUp() {
  if (isSubmitting.value) return

  if (!formValidator.value.validate()) return

  resetError()

  const data: any = {
    ...form,
    token: route.params.token,
  }

  data.ignore_subscribe = true

  isSubmitting.value = true

  await api.auth
    .signup(data)
    .then(async (user) => {
    signIn(user.token!)

    $e('a:auth:sign-up')

    try {
      // TODO: Add to swagger
      if (isEnabledOnboardingFlow.value) {
        const continueAfterOnboardingFlow = 'nc'

        /**
         * Onboarding flow is shown only for new users
         */
        showOnboardingFlowLocalState.value = true

        await navigateTo({
          path: '/',
          query: continueAfterOnboardingFlow ? { continueAfterOnboardingFlow } : {},
        })

        return
      }

      // if user signed up then redirect to ws bases list page
      return await navigateTo({
        name: 'index-typeOrId',
        params: {
          typeOrId: 'nc',
        },
      })
    } catch (e) {
      console.error(e)
    }

    if (isEnabledOnboardingFlow.value) {
      /**
       * Onboarding flow is shown only for new users
       */
      showOnboardingFlowLocalState.value = true
      await navigateTo('/')
      return
    }

    await navigateTo({
      path: '/',
      query: route.query,
    })
  })
    .finally(() => {
      isSubmitting.value = false
    })
}

function resetError() {
  if (error.value) error.value = null
}

function navigateSignIn() {
  navigateTo({
    path: '/signin',
    query: route.query,
  })
}

onMounted(async () => {
  await clearWorkspaces()
})
</script>

<template>
  <div>
    <NuxtLayout>
      <div class="md:bg-primary bg-opacity-5 signup h-full min-h-[600px] flex flex-col justify-center items-center">
        <div class="nmp-auth-logos mb-5">
          <a href="https://iui-eilat.ac.il/" target="_blank" rel="noopener noreferrer">
            <img src="/iui.jpeg" alt="IUI" class="nmp-auth-logo" />
          </a>
          <a
            href="https://iui-eilat.huji.ac.il/en/about-monitoring-program"
            target="_blank"
            rel="noopener noreferrer"
          >
            <img src="/nmp.jpeg" alt="NMP" class="nmp-auth-logo" />
          </a>
          <a href="https://new.huji.ac.il/" target="_blank" rel="noopener noreferrer">
            <img src="/HujiNew.svg" alt="HUJI" class="nmp-auth-logo" />
          </a>
          <img src="/MOE_logo.svg" alt="Ministry of Environmental Protection" class="nmp-auth-logo" />
        </div>

        <div
          class="bg-nc-bg-default relative flex flex-col justify-center gap-2 w-full max-w-[500px] mx-auto p-8 md:(rounded-lg border-1 border-nc-border-gray-medium shadow-xl)"
        >
          <h1 class="prose-2xl font-bold self-center my-4">
            {{ $t('general.signUp') }}
            {{ $route.query.redirect_to === '/referral' ? '& REFER' : '' }}
            {{ $route.query.redirect_to === '/pricing' ? '& BUY' : '' }}
          </h1>

          <h2 v-if="appInfo.firstUser" class="prose !text-primary font-semibold self-center">
            {{ $t('msg.info.signUp.superAdmin') }}
          </h2>

          <a-form ref="formValidator" :model="form" layout="vertical" no-style @finish="signUp">
            <template v-if="!appInfo.disableEmailAuth">
              <Transition name="layout">
                <div
                  v-if="error"
                  class="self-center mb-4 bg-red-500 text-white rounded-lg w-3/4 mx-auto p-1"
                  data-testid="nc-signup-error"
                >
                  <div class="flex items-center gap-2 justify-center">
                    <MaterialSymbolsWarning />
                    <div class="break-words">{{ error }}</div>
                  </div>
                </div>
              </Transition>

              <a-form-item :label="$t('labels.email')" name="email" :rules="formRules.email">
                <a-input
                  v-model:value="form.email"
                  type="email"
                  autocomplete="email"
                  size="large"
                  :placeholder="$t('msg.info.signUp.workEmail')"
                  @focus="resetError"
                />
              </a-form-item>

              <a-form-item :label="$t('labels.password')" name="password" :rules="formRules.password">
                <a-input-password
                  v-model:value="form.password"
                  autocomplete="new-password"
                  size="large"
                  class="password"
                  :placeholder="$t('msg.info.signUp.enterPassword')"
                  @focus="resetError"
                />
              </a-form-item>
            </template>
            <div class="self-center flex flex-col flex-wrap gap-4 items-center mt-4">
              <template v-if="!appInfo.disableEmailAuth">
                <button class="scaling-btn bg-opacity-100" type="submit" :disabled="isSubmitting" :class="{ 'opacity-60 cursor-not-allowed': isSubmitting }">
                  <span class="flex items-center gap-2">
                    <span v-if="isSubmitting" class="nc-signup-spinner" aria-label="Loading" />
                    <MaterialSymbolsRocketLaunchOutline v-else />

                    {{ $t('general.signUp') }}
                  </span>
                </button>
              </template>
              <a
                v-if="appInfo.googleAuthEnabled"
                :href="`${appInfo.ncSiteUrl}/auth/google`"
                class="scaling-btn bg-opacity-100 after:(!bg-nc-bg-default) !text-primary !no-underline"
              >
                <span class="flex items-center gap-2">
                  <LogosGoogleGmail />

                  {{ $t('labels.signUpWithProvider', { provider: 'Google' }) }}
                </span>
              </a>

              <div
                v-if="appInfo.oidcAuthEnabled"
                class="self-center flex flex-col flex-wrap gap-4 items-center mt-4 justify-center"
              >
                <a :href="`${appInfo.ncSiteUrl}/auth/oidc`" class="!text-primary !no-underline">
                  <button type="button" class="scaling-btn bg-opacity-100">
                    <span class="flex items-center gap-2">
                      <MdiLogin />
                      <template v-if="!appInfo.disableEmailAuth">
                        {{ $t('labels.signUpWithProvider', { provider: appInfo.oidcProviderName || 'OpenID Connect' }) }}
                      </template>
                      <template v-else>
                        {{ $t('general.signUp') }}
                      </template>
                    </span>
                  </button>
                </a>
              </div>

              <div class="text-end prose-sm">
                {{ $t('msg.info.signUp.alreadyHaveAccount') }}

                <nuxt-link @click="navigateSignIn">{{ $t('general.signIn') }}</nuxt-link>
              </div>
            </div>
          </a-form>
        </div>

      </div>
    </NuxtLayout>
  </div>
</template>

<style lang="scss">
.signup {
  .nmp-auth-logos {
    @apply flex items-center justify-center gap-6 w-full px-4;
  }

  .nmp-auth-logo {
    @apply h-14 w-auto max-w-[160px] object-contain;
  }

  .ant-input-affix-wrapper,
  .ant-input {
    @apply !appearance-none my-1 border-1 border-solid border-primary border-opacity-50 rounded;
  }

  .password {
    input {
      @apply !border-none !m-0;
    }
  }

  .nc-signup-spinner {
    display: inline-block;
    width: 1rem;
    height: 1rem;
    border: 2px solid currentColor;
    border-right-color: transparent;
    border-radius: 9999px;
    animation: nc-signup-spin 0.7s linear infinite;
  }
}

@keyframes nc-signup-spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
