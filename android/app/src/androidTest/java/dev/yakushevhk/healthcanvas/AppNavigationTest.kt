package dev.yakushevhk.healthcanvas

import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasTestTag
import org.junit.Rule
import org.junit.Test

class AppNavigationTest {
    @get:Rule
    val composeRule = createAndroidComposeRule<MainActivity>()

    private fun waitTag(tag: String) {
        composeRule.waitUntil(timeoutMillis = 5_000) {
            composeRule.onAllNodes(hasTestTag(tag)).fetchSemanticsNodes().isNotEmpty()
        }
    }

    @Test
    fun bottomNavReachesAllConsumerTabs() {
        waitTag("activityHero")
        composeRule.onNodeWithTag("tabFITNESS").performClick()
        waitTag("fitnessScreen")
        composeRule.onNodeWithTag("tabSLEEP").performClick()
        waitTag("sleepScreen")
        composeRule.onNodeWithTag("tabHEALTH").performClick()
        waitTag("healthScreen")
        composeRule.onNodeWithTag("tabTODAY").performClick()
        waitTag("todayScreen")
    }

    @Test
    fun dateControlsAndRangesRemainUsable() {
        waitTag("activityHero")
        composeRule.onNodeWithTag("datePrevious").performClick()
        composeRule.onNodeWithTag("dateNext").performClick()
        composeRule.onNodeWithTag("tabFITNESS").performClick()
        waitTag("fitnessScreen")
        composeRule.onNodeWithTag("rangeMONTH").performClick()
        composeRule.onNodeWithTag("rangeWEEK").performClick()
        composeRule.onNodeWithTag("fitnessScreen").assertIsDisplayed()
    }

    @Test
    fun fixtureErrorStateCanRecoverThroughSettings() {
        waitTag("activityHero")
        composeRule.onNodeWithTag("settingsButton").performClick()
        waitTag("settingsScreen")
        composeRule.onNodeWithTag("choiceERROR").performClick()
        composeRule.onNodeWithTag("tabTODAY").performClick()
        waitTag("errorState")
        composeRule.onNodeWithTag("retryButton").performClick()
        waitTag("activityHero")
    }
}
