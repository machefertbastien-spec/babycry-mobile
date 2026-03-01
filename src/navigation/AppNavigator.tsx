import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { DatasetHomeScreen } from '../screens/dataset/DatasetHomeScreen';
import { LabelScreen } from '../screens/dataset/LabelScreen';
import { RecordScreen } from '../screens/dataset/RecordScreen';

export type RootStackParamList = {
  DatasetHome: undefined;
  Record: undefined;
  Label: {
    recordedUri: string;
    durationMs: number;
    stopReason: 'manual' | 'auto';
    startedAt: string;
    endedAt: string;
  };
};

const Stack = createNativeStackNavigator<RootStackParamList>();

export function AppNavigator() {
  return (
    <NavigationContainer>
      <Stack.Navigator>
        <Stack.Screen
          name="DatasetHome"
          component={DatasetHomeScreen}
          options={{ title: 'BabyCry - Dataset Mode' }}
        />
        <Stack.Screen
          name="Record"
          component={RecordScreen}
          options={{ title: 'Capturer un sample' }}
        />
        <Stack.Screen
          name="Label"
          component={LabelScreen}
          options={{ title: 'Label du sample' }}
        />
      </Stack.Navigator>
    </NavigationContainer>
  );
}
